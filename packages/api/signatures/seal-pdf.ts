import { HttpTimestampAuthority, PDF, type SignWarning } from "@libpdf/core";

import { env } from "@verific/env";

import { loadSigningIdentity, type SigningIdentity } from "./signing-identity";

/**
 * Selo digital do PDF do certificado.
 *
 * O que o selo entrega, e o dossiê de evidências não entrega: bytes que um
 * terceiro verifica sozinho, num leitor de PDF, sem consultar nosso banco e sem
 * confiar em nós. A trilha em `signature_evidence` prova o processo; o selo
 * prova o documento.
 *
 * Nível: **B-T** quando há ACT configurado (assinatura + carimbo do tempo
 * RFC 3161), **B-B** quando não há. A escolha é registrada em `seal_kind` e a
 * página de verificação nunca promete mais do que isso. `B-LT` fica para quando
 * existir uma fonte de revogação real: sem OCSP/CRL, "long-term validation" é
 * rótulo, não propriedade.
 *
 * Indisponibilidade do ACT não impede a emissão: o selo cai para B-B e a linha
 * guarda o aviso. Um certificado sem hora provada é melhor que um certificado
 * que não existe, e o carimbo pode ser reaplicado depois.
 */

export type SealKind = "B-B" | "B-T";

export interface SealResult {
	bytes: Uint8Array;
	kind: SealKind;
	warnings: Array<{ code: string; message: string }>;
}

/** Motivo impresso no dicionário da assinatura. */
const SIGNING_REASON =
	"Certificado emitido e selado digitalmente pela organização do evento";

export async function sealCertificatePdf(
	bytes: Uint8Array,
	input?: { location?: string | null },
): Promise<SealResult | null> {
	const identity = await loadSigningIdentity();
	// Sem identidade (dev sem P12): devolve o PDF como está. Em produção
	// `loadSigningIdentity` já lançou antes de chegar aqui.
	if (!identity) return null;

	const tsa = env.TIMESTAMP_AUTHORITY_URL;
	if (tsa) {
		try {
			return await sign(bytes, identity.signer, tsa, input);
		} catch (error) {
			// ACT fora do ar ou token inválido: segue sem carimbo, registrando.
			console.error(
				"[signatures] carimbo do tempo indisponível, selando em B-B:",
				error,
			);
			const fallback = await sign(bytes, identity.signer, null, input);
			return {
				...fallback,
				warnings: [
					...fallback.warnings,
					{
						code: "timestamp_unavailable",
						message:
							"O carimbo do tempo (RFC 3161) não respondeu; o selo foi aplicado sem hora provada por terceiro.",
					},
				],
			};
		}
	}

	return sign(bytes, identity.signer, null, input);
}

async function sign(
	bytes: Uint8Array,
	signer: SigningIdentity["signer"],
	tsaUrl: string | null,
	input?: { location?: string | null },
): Promise<SealResult> {
	const pdf = await PDF.load(bytes);
	const result = await pdf.sign({
		signer,
		level: tsaUrl ? "B-T" : "B-B",
		...(tsaUrl
			? { timestampAuthority: new HttpTimestampAuthority(tsaUrl) }
			: {}),
		// PAdES: `ETSI.CAdES.detached` é o SubFilter que os validadores
		// (Adobe, EU DSS) reconhecem.
		subFilter: "ETSI.CAdES.detached",
		digestAlgorithm: "SHA-256",
		reason: SIGNING_REASON,
		...(input?.location ? { location: input.location } : {}),
		signingTime: new Date(),
	});

	return {
		bytes: result.bytes,
		kind: tsaUrl ? "B-T" : "B-B",
		warnings: toWarnings(result.warnings),
	};
}

/**
 * `SignWarning` do `@libpdf/core` vira um par serializável: a coluna é `jsonb`
 * e não deve depender da forma interna da biblioteca. Se a biblioteca mudar o
 * formato na 0.x, o pior caso é um aviso genérico — não uma migration.
 */
function toWarnings(warnings: SignWarning[] | undefined) {
	if (!warnings?.length) return [];
	return warnings.map((warning) => {
		const record = warning as unknown as Record<string, unknown>;
		return {
			code:
				warningText(record["code"]) ??
				warningText(record["type"]) ??
				"sign_warning",
			message:
				warningText(record["message"]) ?? "Aviso do assinador de PDF.",
		};
	});
}

/** Só texto vira aviso; o resto descarta e cai no genérico. */
function warningText(value: unknown): string | undefined {
	if (typeof value === "string") return value;
	if (typeof value === "number") return String(value);
	return undefined;
}
