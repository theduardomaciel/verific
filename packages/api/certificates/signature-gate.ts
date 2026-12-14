import { TRPCError } from "@trpc/server";

import type { CertificateSettings } from "@verific/drizzle/certificate-settings";

import { countOutstandingSignatureRequests } from "../signatures/requests";

/**
 * Portão de assinatura na emissão.
 *
 * Com `signaturePolicy.mode === "required"`, emitir exige que todo convite vivo
 * esteja assinado. É o mesmo desenho do portão de arquivamento
 * (`certificates/archive.ts`), e pelo mesmo motivo: o certificado promete
 * imprimir assinaturas, e emitir antes delas existirem produz um PDF que diz
 * "assinado por" quem ainda não assinou.
 *
 * `collect` não trava nada — o organizador pode convidar e emitir em paralelo,
 * e o certificado sai sem o bloco de assinatura enquanto ela não chega. A
 * escolha é dele, e é o padrão.
 */
export async function assertCertificateSignatureGate(input: {
	projectId: string;
	settings: CertificateSettings;
	/** Quem está emitindo. Muda só o texto: o titular não pode agir sozinho. */
	audience?: "organizer" | "holder";
}): Promise<void> {
	if (input.settings.signaturePolicy.mode !== "required") return;

	const outstanding = await countOutstandingSignatureRequests(
		input.projectId,
	);
	if (outstanding === 0) return;

	if (input.audience === "holder") {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"Os certificados deste evento ainda estão em assinatura. Tente novamente mais tarde ou fale com a organização.",
		});
	}

	throw new TRPCError({
		code: "PRECONDITION_FAILED",
		message:
			outstanding === 1
				? "Falta 1 assinatura para emitir. Este evento exige todas as assinaturas antes da emissão."
				: `Faltam ${outstanding} assinaturas para emitir. Este evento exige todas as assinaturas antes da emissão.`,
	});
}
