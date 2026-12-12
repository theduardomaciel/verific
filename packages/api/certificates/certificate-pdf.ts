import { TRPCError } from "@trpc/server";
import { createHash } from "node:crypto";

import { db } from "@verific/drizzle";
import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { and, eq, sql } from "@verific/drizzle/orm";
import {
	documentTemplate,
	documentTemplateVersion,
	eventCertificate,
} from "@verific/drizzle/schema";
import { appUrl } from "@verific/env";

import { recordEvent } from "../lib/event-log";
import { getProjectAccess } from "../lib/project-access";
import { storage } from "../lib/storage";
import { sealCertificatePdf } from "../signatures/seal-pdf";
import { certificateFileName } from "./format";
import { renderCertificatePdf } from "./pdf";
import { resolveSignatureArt } from "./signature-art";

export interface CertificatePdfResult {
	bytes: Uint8Array;
	fileName: string;
}

/**
 * Autorização + cache + renderização do PDF.
 *
 * O dono do certificado ou qualquer membro da organização pode baixar.
 * Revogados nunca são servidos. O cache fica em chave privada que inclui a
 * versão do template; o render só acontece no primeiro download.
 */
export async function getCertificatePdf(input: {
	certificateId: string;
	userId: string;
}): Promise<CertificatePdfResult> {
	const certificate = await db.query.eventCertificate.findFirst({
		where: eq(eventCertificate.id, input.certificateId),
		with: {
			project: {
				columns: { id: true, name: true, certificateSettings: true },
			},
		},
	});
	if (!certificate) {
		throw new TRPCError({
			code: "NOT_FOUND",
			message: "Certificado não encontrado.",
		});
	}

	if (certificate.userId !== input.userId) {
		const access = await getProjectAccess(
			certificate.projectId,
			input.userId,
		);
		if (!access) {
			throw new TRPCError({
				code: "FORBIDDEN",
				message: "Sem permissão para baixar este certificado.",
			});
		}
	}

	if (certificate.revokedAt) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Este certificado foi revogado e não pode ser baixado.",
		});
	}

	const fileName = certificateFileName({
		eventName: certificate.snapshot.event.name,
		kind: certificate.kind,
		holderName: certificate.snapshot.holderName,
		activityTitle: certificate.snapshot.activities[0]?.title,
	});

	if (certificate.pdfKey) {
		try {
			return {
				bytes: await storage.getObjectBytes(certificate.pdfKey),
				fileName,
			};
		} catch {
			// Cache perdido: renderiza de novo e reescreve.
		}
	}

	const lockKey = `certificate-pdf:${certificate.id}`;
	const lockResult = (await db.execute(
		sql`select pg_try_advisory_lock(hashtext(${lockKey})) as locked`,
	)) as unknown as { rows?: Array<{ locked: boolean }> };
	const locked = Boolean(lockResult.rows?.[0]?.locked);

	if (!locked) {
		// Outra requisição está renderizando. Espera o cache aparecer em vez
		// de renderizar duas vezes.
		for (let attempt = 0; attempt < 20; attempt++) {
			await new Promise((resolve) => setTimeout(resolve, 200));
			const fresh = await db.query.eventCertificate.findFirst({
				where: eq(eventCertificate.id, certificate.id),
				columns: { pdfKey: true },
			});
			if (fresh?.pdfKey) {
				return {
					bytes: await storage.getObjectBytes(fresh.pdfKey),
					fileName,
				};
			}
		}
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"O certificado está sendo gerado. Tente novamente em instantes.",
		});
	}

	try {
		const version = await db.query.documentTemplateVersion.findFirst({
			where: and(
				eq(documentTemplateVersion.templateId, certificate.templateId),
				eq(
					documentTemplateVersion.version,
					certificate.templateVersion,
				),
			),
		});
		const template = await db.query.documentTemplate.findFirst({
			where: eq(documentTemplate.id, certificate.templateId),
			columns: { layout: true },
		});
		const layout = version?.layout ?? template?.layout;
		if (!layout) {
			throw new TRPCError({
				code: "PRECONDITION_FAILED",
				message: "Modelo do certificado indisponível.",
			});
		}

		const verificationUrl = `${appUrl}/validar/${certificate.code}`;
		// O renderer é puro: banco, storage e URL assinada ficam aqui.
		const { art, log } = await resolveSignatureArt(layout);
		const logSettings = parseCertificateSettings(
			certificate.project.certificateSettings,
		).signatureLog;
		const rendered = await renderCertificatePdf({
			layout,
			snapshot: certificate.snapshot,
			code: certificate.code,
			verificationUrl,
			issuedAt: certificate.issuedAt,
			signatures: art,
			signatureLog: logSettings.enabled
				? {
						entries: log,
						options: {
							showEmail: logSettings.showEmail,
							showCpf: logSettings.showCpf,
							showIp: logSettings.showIp,
						},
					}
				: null,
		});

		// Selo PAdES. `null` só acontece fora de produção sem identidade
		// configurada; nesse caso o PDF sai como foi renderizado e as colunas
		// de selo ficam nulas, que é o que a verificação mostra.
		const sealed = await sealCertificatePdf(rendered, {
			location: certificate.snapshot.event.institution,
		});
		const bytes = sealed?.bytes ?? rendered;
		// Hash dos bytes finais — depois do selo, nunca antes: assinar muda o
		// arquivo, e o que a verificação recalcula é o que a pessoa baixou.
		const pdfSha256 = createHash("sha256").update(bytes).digest("hex");

		const key = `certificate-pdf/${certificate.projectId}/${certificate.id}/v${certificate.templateVersion}.pdf`;
		try {
			await storage.putObject({
				key,
				bytes,
				contentType: "application/pdf",
			});
			await db
				.update(eventCertificate)
				.set({
					pdfKey: key,
					pdfRenderedAt: new Date(),
					pdfSha256,
					sealedAt: sealed ? new Date() : null,
					sealKind: sealed?.kind ?? null,
					sealWarnings: sealed?.warnings ?? [],
				})
				.where(eq(eventCertificate.id, certificate.id));
			if (sealed) {
				await db.transaction(async (tx) => {
					await recordEvent(tx, {
						projectId: certificate.projectId,
						type: "certificate.pdf_sealed",
						metadata: {
							certificateId: certificate.id,
							sealKind: sealed.kind,
							pdfSha256,
							warnings: sealed.warnings.length,
						},
					});
				});
			}
		} catch {
			// Sem storage configurado, o download ainda funciona nesta requisição.
		}

		return { bytes, fileName };
	} finally {
		await db.execute(sql`select pg_advisory_unlock(hashtext(${lockKey}))`);
	}
}
