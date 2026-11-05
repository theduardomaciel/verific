import type { CertificateSettings } from "@verific/drizzle/certificate-settings";
import { and, eq } from "@verific/drizzle/orm";
import {
	documentTemplate,
	documentTemplateVersion,
} from "@verific/drizzle/schema";

import type { Tx } from "../seats";
import type { CertificateKind, CertificateScope } from "./candidates";

function templateKind(kind: CertificateKind) {
	return `certificate_${kind}` as const;
}

export function buildStarterCertificateLayout(input: {
	kind: CertificateKind;
	scope: CertificateScope;
	settings: CertificateSettings;
}) {
	const { kind, scope, settings } = input;
	const institution =
		settings.issuer.institution || "A organização do evento";
	const intro =
		kind === "monitor"
			? `${institution} atesta a atuação de`
			: `${institution} atesta a participação de`;
	const body =
		kind === "speaker"
			? `como palestrante, com carga horária de **{{workload}}**.`
			: kind === "monitor"
				? `na monitoria do evento, com carga horária de **{{workload}}**.`
				: scope === "activity"
					? `na atividade, com carga horária de **{{workload}}**.`
					: `no evento, com carga horária de **{{workload}}**.`;

	return {
		version: 1 as const,
		page: { size: "a4" as const, orientation: "landscape" as const },
		artworkUrl: "",
		artworkPixels: null,
		elements: [
			{
				id: "intro",
				type: "text" as const,
				x: 0.084,
				y: 0.295,
				w: 0.4,
				h: 0.08,
				content: intro,
				fontSizePt: 17,
				minFontSizePt: 10,
				weight: 300,
				align: "left" as const,
				anchor: "top" as const,
				maxLines: 3,
			},
			{
				id: "name",
				type: "dynamic_field" as const,
				field: "participant_name",
				x: 0.084,
				y: 0.42,
				w: 0.48,
				h: 0.1,
				content: "",
				fontSizePt: 28,
				minFontSizePt: 16,
				weight: 700,
				align: "left" as const,
				anchor: "bottom" as const,
				maxLines: 2,
			},
			{
				id: "body",
				type: "text" as const,
				x: 0.084,
				y: 0.615,
				w: 0.4,
				h: 0.2,
				content: body,
				fontSizePt: 17,
				minFontSizePt: 10,
				weight: 300,
				align: "left" as const,
				anchor: "top" as const,
				maxLines: 8,
			},
			{
				id: "verification",
				type: "verification" as const,
				x: 0.72,
				y: 0.063,
				w: 0.236,
				h: 0.18,
				content: "",
				message:
					"Para verificar a validade deste certificado, acesse {{verification_url}} e insira o código {{code}}",
				showQr: true,
				showCode: true,
				qrSizeMm: 15,
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				align: "right" as const,
				anchor: "top" as const,
				maxLines: 4,
			},
		],
	};
}

export async function ensureCertificateTemplate(
	tx: Tx,
	input: {
		projectId: string;
		kind: CertificateKind;
		scope: CertificateScope;
		settings: CertificateSettings;
		createdByUserId: string;
	},
) {
	const kind = templateKind(input.kind);
	const existing = await tx.query.documentTemplate.findFirst({
		where: and(
			eq(documentTemplate.projectId, input.projectId),
			eq(documentTemplate.kind, kind),
			eq(documentTemplate.scope, input.scope),
		),
	});
	if (existing) return existing;

	const layout = buildStarterCertificateLayout({
		kind: input.kind,
		scope: input.scope,
		settings: input.settings,
	});
	const [created] = await tx
		.insert(documentTemplate)
		.values({
			projectId: input.projectId,
			kind,
			scope: input.scope,
			name:
				input.kind === "participant"
					? "Certificado de participação"
					: input.kind === "monitor"
						? "Certificado de monitoria"
						: "Certificado de palestrante",
			layout,
			version: 1,
			ready: true,
			createdByUserId: input.createdByUserId,
		})
		.onConflictDoNothing()
		.returning();

	if (created) {
		await tx.insert(documentTemplateVersion).values({
			templateId: created.id,
			version: created.version,
			layout,
			createdByUserId: input.createdByUserId,
		});
		return created;
	}

	const raced = await tx.query.documentTemplate.findFirst({
		where: and(
			eq(documentTemplate.projectId, input.projectId),
			eq(documentTemplate.kind, kind),
			eq(documentTemplate.scope, input.scope),
		),
	});
	if (!raced) throw new Error("Não foi possível criar o modelo.");
	return raced;
}
