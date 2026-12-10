import { TRPCError } from "@trpc/server";

import { env } from "@verific/env";

/**
 * Gate de emissão de certificados: o evento precisa estar arquivado.
 *
 * `CERTIFICATES_ARCHIVE_GATE=off` existe só para desenvolvimento/testes.
 * Em produção o valor é ignorado de propósito — um deploy de teste não pode
 * liberar emissão em evento não arquivado por acidente.
 */
export function isCertificateArchiveGateEnabled(): boolean {
	if ((env.CERTIFICATES_ARCHIVE_GATE ?? "on") === "on") return true;
	if (env.NODE_ENV === "production") {
		console.error(
			"[certificates] CERTIFICATES_ARCHIVE_GATE=off ignorado em produção; o evento precisa estar arquivado.",
		);
		return true;
	}
	return false;
}

export function assertCertificateArchiveGate(project: {
	isArchived: boolean | null;
}): void {
	if (isCertificateArchiveGateEnabled() && !project.isArchived) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"Arquive o evento antes de emitir certificados. O arquivamento congela os dados que serão certificados.",
		});
	}
}
