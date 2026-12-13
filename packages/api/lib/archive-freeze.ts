import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { eq } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	activityWaitlist,
	formField,
	formSection,
	formVersion,
	participant,
	project,
	speaker,
	tag,
} from "@verific/drizzle/schema";

/**
 * Mutation paths that remain allowed while the event is archived.
 *
 * - `setProjectArchived`: the only way out of the freeze.
 * - certificate module: `certificatesRouter` and `signaturesRouter` are
 *   merged at the root of `appRouter`, so their procedures have no
 *   `certificates.` prefix (paths are `issueCertificates`, `createSignature`,
 *   etc.). The module must keep working after archive, including the
 *   signatures referenced by templates.
 *
 * Everything else is blocked by the centralized middleware in `trpc.ts`.
 * Auth/account mutations have no `projectId` and are not event-scoped.
 */
const ARCHIVE_FREEZE_ALLOWED_PATHS = new Set([
	"setProjectArchived",
	// Visitas ao perfil são telemetria pública, não alteram dados do evento.
	"recordProfileVisit",
	// Upload só grava um objeto no storage; a mutação que o usa continua
	// bloqueada. Necessário para enviar a arte do certificado após arquivar.
	"requestImageUpload",
	// Módulo de certificados (`routers/certificates.ts`).
	"updateCertificateSettings",
	"saveCertificateTemplate",
	"renderCertificateSample",
	"issueCertificates",
	"startCertificateExport",
	"reissueCertificate",
	"revokeCertificate",
	// Emissão e convites sob demanda só acontecem depois do arquivamento: o
	// fluxo inteiro do titular vive nesta janela. Sem estas entradas o
	// congelamento fecha a porta que o gate de arquivo exige aberta.
	"issueMyCertificate",
	"sendCertificateInvitations",
	// Avisar quem já tem certificado não altera dados do evento, e a emissão
	// que ele avisa só acontece depois do arquivamento.
	"notifyIssuedCertificates",
	"requestCertificateReview",
	"resolveCertificateRequest",
	// Reabrir o selo é o caminho de volta justamente para evento arquivado.
	"reopenCertificationSeal",
	// Confirmação de dados do titular (`routers/forms.ts`): é a última chance
	// de corrigir nome e formulário antes de emitir, e o evento já está
	// arquivado quando ela acontece.
	"confirmMyCertificateData",
	// Assinaturas usadas nos templates (`routers/signatures.ts`).
	"createSignature",
	"updateSignature",
	"deleteSignature",
]);

export function isArchiveFreezeAllowed(path: string): boolean {
	return ARCHIVE_FREEZE_ALLOWED_PATHS.has(path);
}

function stringField(input: unknown, key: string): string | null {
	if (!input || typeof input !== "object") return null;
	const value = (input as Record<string, unknown>)[key];
	return typeof value === "string" && value.length > 0 ? value : null;
}

function numberField(input: unknown, key: string): number | null {
	if (!input || typeof input !== "object") return null;
	const value = (input as Record<string, unknown>)[key];
	return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Resolve o evento dono de uma mutation a partir dos ids que os routers já
 * recebem. Retorna `null` quando a mutation não é escopada por evento
 * (criação de evento, conta, auth) ou quando o id não existe — nesse caso o
 * handler original responde NOT_FOUND/FORBIDDEN.
 */
export async function resolveMutationProjectId(
	path: string,
	input: unknown,
): Promise<string | null> {
	const projectId = stringField(input, "projectId");
	if (projectId) return projectId;

	const projectUrl = stringField(input, "projectUrl");
	if (projectUrl) {
		const row = await db.query.project.findFirst({
			where: eq(project.url, projectUrl),
			columns: { id: true },
		});
		return row?.id ?? null;
	}

	const activityId = stringField(input, "activityId");
	if (activityId) {
		const row = await db.query.activity.findFirst({
			where: eq(activity.id, activityId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const participantId = stringField(input, "participantId");
	if (participantId) {
		const row = await db.query.participant.findFirst({
			where: eq(participant.id, participantId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const sessionId = stringField(input, "sessionId");
	if (sessionId) {
		const [row] = await db
			.select({ projectId: activity.projectId })
			.from(activitySession)
			.innerJoin(activity, eq(activity.id, activitySession.activityId))
			.where(eq(activitySession.id, sessionId))
			.limit(1);
		return row?.projectId ?? null;
	}

	const speakerId = numberField(input, "speakerId");
	if (speakerId !== null) {
		const row = await db.query.speaker.findFirst({
			where: eq(speaker.id, speakerId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const tagId = stringField(input, "tagId");
	if (tagId) {
		const row = await db.query.tag.findFirst({
			where: eq(tag.id, tagId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const fieldId = stringField(input, "fieldId");
	if (fieldId) {
		const row = await db.query.formField.findFirst({
			where: eq(formField.id, fieldId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const sectionId = stringField(input, "sectionId");
	if (sectionId) {
		const row = await db.query.formSection.findFirst({
			where: eq(formSection.id, sectionId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const versionId = stringField(input, "versionId");
	if (versionId) {
		const row = await db.query.formVersion.findFirst({
			where: eq(formVersion.id, versionId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const enrollmentId = stringField(input, "enrollmentId");
	if (enrollmentId) {
		const row = await db.query.activityWaitlist.findFirst({
			where: eq(activityWaitlist.id, enrollmentId),
			columns: { activityId: true },
			with: { activity: { columns: { projectId: true } } },
		});
		return row?.activity?.projectId ?? null;
	}

	if (path === "deleteSpeaker") {
		const speakerIdFromId = numberField(input, "id");
		if (speakerIdFromId === null) return null;
		const row = await db.query.speaker.findFirst({
			where: eq(speaker.id, speakerIdFromId),
			columns: { projectId: true },
		});
		return row?.projectId ?? null;
	}

	const id = stringField(input, "id");
	if (!id) return null;

	if (path === "updateProject" || path === "deleteProject") return id;

	return null;
}

export async function assertProjectNotArchived(
	projectId: string,
): Promise<void> {
	const row = await db.query.project.findFirst({
		where: eq(project.id, projectId),
		columns: { isArchived: true },
	});
	if (row?.isArchived) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message:
				"O evento está arquivado. Desarquive-o para alterar dados; a emissão de certificados continua disponível.",
		});
	}
}
