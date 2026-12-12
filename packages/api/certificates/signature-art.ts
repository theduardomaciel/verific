import { db } from "@verific/drizzle";
import { parseCertificateTemplateLayout } from "@verific/drizzle/certificate-template";
import { inArray } from "@verific/drizzle/orm";
import { eventSignature, signatureRequest } from "@verific/drizzle/schema";

import { storage } from "../lib/storage";
import { authMethodShortLabel } from "../signatures/labels";
import { isPrivatePurpose } from "../uploads";

import type { ImagePurpose } from "../uploads";
import type { ResolvedSignatureArt } from "./pdf";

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
): Promise<Map<string, ResolvedSignatureArt>> {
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
	if (ids.length === 0) return out;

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
				signatureId: signatureRequest.signatureId,
				authMethod: signatureRequest.authMethod,
				signedAt: signatureRequest.signedAt,
			})
			.from(signatureRequest)
			.where(inArray(signatureRequest.signatureId, ids)),
	]);

	const bySignatureId = new Map(
		provenance
			.filter((row) => row.signatureId && row.signedAt)
			.map((row) => [row.signatureId as string, row]),
	);

	for (const signature of signatures) {
		const url = await readableUrl(signature.imageUrl);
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
	return out;
}

/**
 * URL que o `fetch` do renderer consegue abrir. Objeto privado (assinatura
 * coletada por link) precisa de URL assinada de curta duração; o resto é
 * público e vai direto.
 */
async function readableUrl(imageUrl: string): Promise<string | null> {
	const key = storage.extractKey(imageUrl);
	if (!key) return null;
	const purpose = key.split("/")[0] as ImagePurpose;
	try {
		if (isPrivatePurpose(purpose)) {
			// Cinco minutos: o renderer baixa na mesma requisição.
			return await storage.createPresignedGet(key, 300);
		}
		return storage.getPublicUrl(key);
	} catch {
		// Storage não configurado (dev sem S3): o bloco sai sem imagem.
		return null;
	}
}
