import type { CertificateSettings } from "@verific/drizzle/certificate-settings";
import { templateScopeForIssueScope } from "@verific/drizzle/certificate-template";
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

function modalityAdverb(modality: CertificateSettings["issuer"]["modality"]) {
	if (modality === "online") return "de forma online";
	if (modality === "hibrido") return "de forma híbrida";
	return "presencialmente";
}

function editionPhrase(edition: string | null) {
	const trimmed = edition?.trim();
	if (!trimmed) return "";
	// Evita "edição da edição" quando o campo já contém a palavra.
	if (/edi[cç][aã]o/i.test(trimmed)) return `na ${trimmed}`;
	return `na ${trimmed} edição`;
}

function eventNamePhrase(settings: CertificateSettings, eventName: string) {
	const bold = `**${eventName}**`;
	const acronym = settings.issuer.acronym?.trim();
	return acronym ? `${bold} (${acronym})` : bold;
}

export function buildStarterCertificateLayout(input: {
	kind: CertificateKind;
	scope: CertificateScope;
	settings: CertificateSettings;
	eventName?: string;
}) {
	const { kind, scope, settings } = input;
	const eventName = input.eventName ?? "o evento";
	const article = settings.issuer.institutionArticle || "O";
	const institution =
		settings.issuer.institution.trim() || "A organização do evento";
	const introBase =
		settings.issuer.institution.trim() && article
			? `${article} ${institution}`
			: institution;
	const intro =
		kind === "monitor"
			? `${introBase} atesta a atuação de`
			: kind === "speaker" && scope === "event"
				? `${introBase} atesta a participação de`
				: `${introBase} atesta a participação de`;

	const edition = editionPhrase(settings.issuer.edition);
	const editionPart = edition ? `${edition} ` : "";
	const eventPart = `${editionPart}${eventNamePhrase(settings, eventName)}`;
	// Período e modalidade ficam como texto corrido editável; os valores
	// por pessoa (nome, carga, atividade, código) seguem como placeholders.
	const modality = modalityAdverb(settings.issuer.modality);

	let body: string;
	if (scope === "activity") {
		if (kind === "participant") {
			body = `{{no_na}} {{activity_type}} “**{{activity_title}}**”, {{realizado}} ${eventPart}, {{activity_date}}, ${modality}, com carga horária de **{{workload}}**.`;
		} else if (kind === "monitor") {
			body = `na monitoria {{do_da}} {{activity_type}} “**{{activity_title}}**”, {{realizado}} ${eventPart}, {{activity_date}}, ${modality}, com carga horária de **{{workload}}**.`;
		} else {
			body = `como {{role}} {{do_da}} {{activity_type}} “**{{activity_title}}**”, {{realizado}} ${eventPart}, {{activity_date}}, ${modality}, com carga horária de **{{workload}}**.`;
		}
	} else if (kind === "speaker") {
		body = `como palestrante ${eventPart}, ${modality}, ministrando {{activities}}, totalizando a carga horária de **{{workload}}**.`;
	} else if (kind === "monitor") {
		body = `na monitoria de atividades ${eventPart}, ${modality}, totalizando a carga horária de **{{workload}}**.`;
	} else {
		body = `${eventPart}, ${modality}, totalizando a carga horária de **{{workload}}**.`;
	}

	return {
		version: 1 as const,
		page: { size: "a4" as const, orientation: "landscape" as const },
		artworkUrl: "",
		artworkName: "",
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
				maxLines: null,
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
				id: "verification-message",
				type: "text" as const,
				x: 0.72,
				y: 0.063,
				w: 0.17,
				h: 0.1,
				content:
					"Para verificar a validade deste certificado, acesse {{verification_url}} e insira o código abaixo.",
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				align: "right" as const,
				anchor: "top" as const,
				maxLines: 4,
			},
			{
				id: "verification-code",
				type: "verification_code" as const,
				x: 0.72,
				y: 0.14,
				w: 0.17,
				h: 0.04,
				content: "",
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				align: "right" as const,
				anchor: "top" as const,
				maxLines: 1,
			},
			{
				id: "verification-qr",
				type: "qr" as const,
				x: 0.905,
				y: 0.063,
				w: 0.0505,
				h: 0.0714,
				content: "",
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				align: "left" as const,
				anchor: "top" as const,
				maxLines: 1,
			},
		],
	};
}

/**
 * O certificado só fica pronto com verificação: bloco legado ou os
 * elementos separados (QR e/ou código). Mantém os modelos antigos válidos.
 */
export function layoutHasVerification(
	elements: readonly { type: string; enabled?: boolean }[],
): boolean {
	return elements.some(
		(element) =>
			element.enabled !== false &&
			(element.type === "verification" ||
				element.type === "qr" ||
				element.type === "verification_code"),
	);
}

export async function ensureCertificateTemplate(
	tx: Tx,
	input: {
		projectId: string;
		kind: CertificateKind;
		scope: CertificateScope;
		settings: CertificateSettings;
		eventName?: string;
		createdByUserId: string;
	},
) {
	const kind = templateKind(input.kind);
	// O certificado de recepção usa o modelo do evento: a recepção não é uma
	// atividade, então o texto é o do certificado geral.
	const templateScope = templateScopeForIssueScope(input.scope);
	const existing = await tx.query.documentTemplate.findFirst({
		where: and(
			eq(documentTemplate.projectId, input.projectId),
			eq(documentTemplate.kind, kind),
			eq(documentTemplate.scope, templateScope),
		),
	});
	if (existing) return existing;

	const layout = buildStarterCertificateLayout({
		kind: input.kind,
		scope: templateScope,
		settings: input.settings,
		eventName: input.eventName,
	});
	const hasVerification = layoutHasVerification(
		(
			layout as unknown as {
				elements: { type: string; enabled?: boolean }[];
			}
		).elements,
	);
	const [created] = await tx
		.insert(documentTemplate)
		.values({
			projectId: input.projectId,
			kind,
			scope: templateScope,
			name:
				input.kind === "participant"
					? "Certificado de participação"
					: input.kind === "monitor"
						? "Certificado de monitoria"
						: "Certificado de palestrante",
			layout,
			version: 1,
			ready: hasVerification,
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
