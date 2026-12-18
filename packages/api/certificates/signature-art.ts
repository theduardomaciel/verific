import { db } from "@verific/drizzle";
import { parseCertificateTemplateLayout } from "@verific/drizzle/certificate-template";
import { asc, eq, inArray } from "@verific/drizzle/orm";
import {
	eventSignature,
	signatureEvidence,
	signatureRequest,
} from "@verific/drizzle/schema";

import { requireProjectPermission } from "../lib/project-access";
import { storage } from "../lib/storage";
import { authMethodShortLabel } from "../signatures/labels";
import { isPrivatePurpose } from "../uploads";
import { removeArtBackground } from "./art-background";

import type { ImagePurpose } from "../uploads";
import type { ResolvedSignatureArt, SignatureLogEntry } from "./pdf";

export interface ResolvedSignatures {
	/** Arte desenhável por id de `event_signatures`. */
	art: Map<string, ResolvedSignatureArt>;
	/** Registro de assinaturas para a página de evidências do PDF. */
	log: SignatureLogEntry[];
}

/**
 * Traduz os elementos `signature` do layout em arte desenhável.
 *
 * O renderer do PDF é puro e recebe isso pronto. Aqui ficam as três coisas que
 * ele não pode fazer: ler o banco, decidir se o objeto é privado e assinar a URL
 * de leitura.
 *
 * A proveniência vem de `signature_requests` pelo `signature_id`: se não houver
 * pedido assinado correspondente, a assinatura é um PNG que a organização subiu
 * e o bloco não imprime a linha "assinado eletronicamente".
 */
export async function resolveSignatureArt(
	layout: unknown,
): Promise<ResolvedSignatures> {
	const out = new Map<string, ResolvedSignatureArt>();
	const parsed = parseCertificateTemplateLayout(layout);
	const ids = [
		...new Set(
			parsed.elements
				.filter(
					(element) =>
						element.type === "signature" && element.signatureId,
				)
				.map((element) => element.signatureId as string),
		),
	];
	if (ids.length === 0) return { art: out, log: [] };

	const [signatures, provenance] = await Promise.all([
		db
			.select({
				id: eventSignature.id,
				name: eventSignature.name,
				title: eventSignature.title,
				imageUrl: eventSignature.imageUrl,
			})
			.from(eventSignature)
			.where(inArray(eventSignature.id, ids)),
		db
			.select({
				id: signatureRequest.id,
				signatureId: signatureRequest.signatureId,
				signerName: signatureRequest.signerName,
				signerTitle: signatureRequest.signerTitle,
				signerRole: signatureRequest.signerRole,
				signerEmail: signatureRequest.signerEmail,
				signerCpf: signatureRequest.signerCpf,
				authMethod: signatureRequest.authMethod,
				sentAt: signatureRequest.sentAt,
				firstViewedAt: signatureRequest.firstViewedAt,
				authenticatedAt: signatureRequest.authenticatedAt,
				signedAt: signatureRequest.signedAt,
				boundFingerprint: signatureRequest.boundFingerprint,
			})
			.from(signatureRequest)
			.where(inArray(signatureRequest.signatureId, ids)),
	]);

	const bySignatureId = new Map(
		provenance
			.filter((row) => row.signatureId && row.signedAt)
			.map((row) => [row.signatureId as string, row]),
	);

	// Trilha de evidências por pedido: uma query só. Interessa a cabeça da
	// cadeia (o `hash` do maior `seq`) e o IP de quem assinou — `boundFingerprint`
	// é sha256 de IP+User-Agent, não serve para imprimir.
	const heads = new Map<string, string>();
	const ips = new Map<string, string>();
	const requestIds = provenance.map((row) => row.id);
	if (requestIds.length > 0) {
		const chain = await db
			.select({
				requestId: signatureEvidence.requestId,
				seq: signatureEvidence.seq,
				type: signatureEvidence.type,
				hash: signatureEvidence.hash,
				ip: signatureEvidence.ip,
			})
			.from(signatureEvidence)
			.where(inArray(signatureEvidence.requestId, requestIds))
			.orderBy(asc(signatureEvidence.seq));
		for (const row of chain) {
			heads.set(row.requestId, row.hash);
			if (row.type === "signature_captured" && row.ip) {
				ips.set(row.requestId, row.ip);
			}
		}
	}

	const log: SignatureLogEntry[] = provenance
		.filter((row) => row.signedAt)
		.map((row) => ({
			signerName: row.signerName,
			signerTitle: row.signerTitle,
			signerRole: row.signerRole,
			email: row.signerEmail,
			cpf: row.signerCpf,
			ip: ips.get(row.id) ?? null,
			authMethodLabel: authMethodShortLabel(row.authMethod),
			signedAt: row.signedAt,
			evidenceHead: heads.get(row.id) ?? null,
			steps: [
				{ label: "Convite enviado", at: row.sentAt },
				{ label: "Link aberto", at: row.firstViewedAt },
				{ label: "Código confirmado", at: row.authenticatedAt },
				{ label: "Assinatura registrada", at: row.signedAt },
			].flatMap((step) =>
				step.at ? [{ label: step.label, at: step.at }] : [],
			),
		}));

	for (const signature of signatures) {
		const url = await readableSignatureUrl(signature.imageUrl);
		if (!url) continue;
		const provenanceRow = bySignatureId.get(signature.id);
		out.set(signature.id, {
			imageUrl: url,
			name: signature.name,
			title: signature.title,
			signedAt: provenanceRow?.signedAt ?? null,
			authMethodLabel: provenanceRow
				? authMethodShortLabel(provenanceRow.authMethod)
				: null,
		});
	}
	return { art: out, log };
}

/**
 * URL que o navegador e o `fetch` do renderer conseguem abrir.
 *
 * A coluna `image_url` guarda a chave do objeto, não um endereço: para a
 * assinatura coletada por link o balde é privado, e o endereço só existe
 * assinado. O renderer precisa de poucos minutos; a tela do editor, de uma
 * sessão inteira.
 */
export async function readableSignatureUrl(
	imageUrl: string,
	ttlSeconds = 300,
): Promise<string | null> {
	const key = storage.extractKey(imageUrl);
	if (!key) return null;
	const purpose = key.split("/")[0] as ImagePurpose;
	try {
		if (isPrivatePurpose(purpose)) {
			return await storage.createPresignedGet(key, ttlSeconds);
		}
		return storage.getPublicUrl(key);
	} catch {
		// Storage não configurado (dev sem S3): o bloco sai sem imagem.
		return null;
	}
}

/**
 * Bytes da arte de uma assinatura como a tela deve mostrá-la.
 *
 * A biblioteca e a prévia do editor não podem usar o endereço do objeto: o
 * arquivo pode ter vindo com fundo branco (ou preto) chapado, que sobre a arte
 * do certificado aparece como caixa atrás do nome. Aqui o fundo sai como
 * transparência, com a mesma função que o renderer do PDF chama — a prévia não
 * pode mostrar um desenho diferente do arquivo.
 *
 * O objeto guardado não muda. A rota `/api/signatures/[id]/art` é o único
 * consumidor: ela exige sessão e permissão no evento, e o balde privado da
 * assinatura coletada por link continua fechado.
 */
export async function readSignatureArt(input: {
	signatureId: string;
	userId: string;
}): Promise<{ bytes: Uint8Array } | null> {
	const row = await db.query.eventSignature.findFirst({
		where: eq(eventSignature.id, input.signatureId),
	});
	if (!row) return null;
	await requireProjectPermission(
		row.projectId,
		input.userId,
		"certificates.manage",
	);
	const key = storage.extractKey(row.imageUrl);
	// Sem storage (dev sem S3) o bloco sai sem imagem, como no PDF.
	if (!key || !storage.isConfigured()) return null;
	const bytes = await storage.getObjectBytes(key).catch(() => null);
	if (!bytes) return null;
	const cleared = await removeArtBackground(bytes).catch(() => null);
	return { bytes: cleared ?? bytes };
}
