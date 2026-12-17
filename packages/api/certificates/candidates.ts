import { db } from "@verific/drizzle";
import {
	allowsPerActivityParticipant,
	parseCertificateSettings,
	type CertificateSettings,
} from "@verific/drizzle/certificate-settings";
import {
	CERTIFICATE_RECEPTION_ACTIVITY_ID,
	CERTIFICATE_RECEPTION_TITLE,
} from "@verific/drizzle/certificate-template";
import type {
	CertificateSnapshot,
	CertificateReceptionCredit,
} from "@verific/drizzle/certificate-template";
import { and, eq, inArray, isNull } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	eventCertificate,
	participant,
	participantCheckin,
	participantOnActivity,
	project,
	sessionAttendance,
	speaker,
	speakerOnActivity,
} from "@verific/drizzle/schema";
import { eventTimeZone } from "@verific/drizzle/time";

import { activityMinutes } from "./activity-load";
import { excludeMonitorAttendance } from "./attendance";
import {
	sortCertificateCandidates,
	type CertificateCandidateSort,
} from "./candidates-sort";
import {
	CERTIFICATE_OVERLAP_EVENT_BLOCKED_REASON,
	CERTIFICATE_OVERLAP_PART_BLOCKED_REASON,
	resolveCertificateEligibility,
	type CertificateCandidateEligibility,
} from "./eligibility";
import { computeWorkloadFromRecords } from "./workload";

import type { WorkloadReceptionCredit } from "./workload";

export type CertificateKind = "participant" | "monitor" | "speaker";
/**
 * `reception` é o documento que cobre apenas as horas de presença no evento —
 * uma parte como o por atividade, mas sem atividade associada.
 */
export type CertificateScope = "event" | "activity" | "reception";

export type CandidateActivity = CertificateSnapshot["activities"][number];

export type CandidateReceptionCredit = CertificateReceptionCredit;

export interface CandidateNotCountedActivity {
	activityId: string;
	title: string;
	workloadMinutes: number;
}

export interface CertificateCandidateOverlap {
	hasEventCertificate: boolean;
	/** Certificados por atividade do mesmo tipo (para o modo restrito). */
	activityCertificateIds: string[];
	/** Já existe certificado desta atividade específica. */
	hasActivityCertificate: boolean;
	/** Já existe o documento só de participação no evento. */
	hasReceptionCertificate: boolean;
}

/**
 * Documentos que cobrem uma parte do evento: os por atividade e o de
 * participação. Nenhum deles convive com o total no modo restrito.
 */
export function hasPartialCertificate(
	overlap: CertificateCandidateOverlap,
): boolean {
	return (
		overlap.activityCertificateIds.length > 0 ||
		overlap.hasReceptionCertificate
	);
}

/**
 * Modo restrito: um documento ativo por pessoa e tipo. O total fecha as partes
 * e ter uma parte fecha o total — em nenhuma ordem a pessoa acumula dois
 * documentos que somam as mesmas horas. Devolve o motivo, para a mesma frase
 * valer na prévia, no cartão do titular e na recusa do servidor.
 */
export function exclusivityReason(
	overlap: CertificateCandidateOverlap,
	scope: CertificateScope,
	overlapPolicy: "allow" | "block",
): string | null {
	if (overlapPolicy !== "block") return null;
	if (scope === "event") {
		return hasPartialCertificate(overlap)
			? CERTIFICATE_OVERLAP_EVENT_BLOCKED_REASON
			: null;
	}
	return overlap.hasEventCertificate
		? CERTIFICATE_OVERLAP_PART_BLOCKED_REASON
		: null;
}

export interface CertificateCandidate {
	userId: string;
	participantId: string;
	holderName: string;
	kind: CertificateKind;
	scope: CertificateScope;
	activityId: string | null;
	activityTitle: string | null;
	roleLabel: string;
	workloadMinutes: number;
	eligible: boolean;
	/** Estado filtrável correspondente a `eligible`/`reason`. */
	eligibility: CertificateCandidateEligibility;
	reason: string | null;
	activities: CandidateActivity[];
	/** Créditos de participação no evento que entram no total. */
	reception: CandidateReceptionCredit[];
	/** Atividades inscritas mas não assistidas; não entram na carga. */
	notCountedActivities: CandidateNotCountedActivity[];
	/**
	 * Só no escopo evento do participante: `true` quando havia crédito de
	 * participação que o piso do evento descartou.
	 */
	receptionNeedsActivity?: boolean;
	overlap: CertificateCandidateOverlap;
	/** Preenchido pela prévia de emissão (preflight). */
	hasOverflow?: boolean;
	overflowElements?: string[];
}

export interface CertificateCandidatesResult {
	project: {
		id: string;
		name: string;
		startDate: Date;
		endDate: Date;
		isArchived: boolean | null;
	};
	settings: CertificateSettings;
	candidates: CertificateCandidate[];
}

type ActivityRow = {
	id: string;
	name: string;
	category: string;
	workload: number | null;
	sessions: Array<{ id: string; startsAt: Date; endsAt: Date }>;
};

function candidateActivity(row: ActivityRow): CandidateActivity {
	const sessions = [...row.sessions].sort(
		(a, b) => a.startsAt.getTime() - b.startsAt.getTime(),
	);
	const first = sessions[0];
	const last = sessions[sessions.length - 1];
	return {
		id: row.id,
		title: row.name,
		type: row.category,
		dateStart: (first?.startsAt ?? new Date()).toISOString(),
		dateEnd: (last?.endsAt ?? new Date()).toISOString(),
		durationMinutes: activityMinutes(row),
	};
}

function groupBy<T>(items: readonly T[], key: (item: T) => string) {
	const map = new Map<string, T[]>();
	for (const item of items) {
		const id = key(item);
		const list = map.get(id);
		if (list) list.push(item);
		else map.set(id, [item]);
	}
	return map;
}

function receptionCredits(
	credits: readonly WorkloadReceptionCredit[],
	periodLabels: ReadonlyMap<string, string>,
): CandidateReceptionCredit[] {
	return credits.map((credit) => ({
		day: credit.day,
		minutes: credit.minutes,
		reason: credit.reason,
		periodLabel: credit.periodId
			? (periodLabels.get(credit.periodId) ?? null)
			: null,
	}));
}

export function eventDisplayName(row: {
	displayName: string | null;
	user: { name: string };
}): string {
	return row.displayName?.trim() || row.user.name;
}

export interface CertificateCandidatesInput {
	eventId: string;
	kind: CertificateKind;
	scope: CertificateScope;
	activityId?: string | null;
	sort?: CertificateCandidateSort;
	/**
	 * Restringe o cálculo a um titular. É o caminho do próprio participante:
	 * as consultas passam a ser filtradas pelos vínculos dele, então o custo
	 * não cresce com o tamanho do evento.
	 */
	userId?: string;
}

/**
 * Tudo que o cálculo de candidatos precisa, já carregado. Existe para que o
 * fluxo do titular carregue uma vez e avalie vários escopos sem repetir
 * consultas — sem duplicar a regra de elegibilidade.
 */
export async function loadCertificateCandidateContext(input: {
	eventId: string;
	userId?: string;
}) {
	const projectRow = await db.query.project.findFirst({
		where: eq(project.id, input.eventId),
		columns: {
			id: true,
			name: true,
			startDate: true,
			endDate: true,
			isArchived: true,
			certificateSettings: true,
			// Marca do evento: o diálogo de emissão desenha a prévia do
			// documento com o logo e as cores da organização.
			logoUrl: true,
			largeLogoUrl: true,
			primaryColor: true,
			secondaryColor: true,
			theme: true,
		},
	});
	if (!projectRow) throw new Error("Evento não encontrado.");

	const scoped = input.userId !== undefined;
	const participants = await db.query.participant.findMany({
		where: scoped
			? and(
					eq(participant.projectId, input.eventId),
					eq(participant.userId, input.userId!),
				)
			: eq(participant.projectId, input.eventId),
		columns: { id: true, userId: true, displayName: true },
		with: { user: { columns: { name: true } } },
	});

	const participantIds = participants.map((row) => row.id);
	const userIds = participants.map((row) => row.userId);

	const [
		activities,
		attendanceRows,
		enrollments,
		speakers,
		checkins,
		activeCertificates,
	] = await Promise.all([
		db.query.activity.findMany({
			where: eq(activity.projectId, input.eventId),
			columns: {
				id: true,
				name: true,
				category: true,
				workload: true,
			},
			with: {
				sessions: {
					columns: { id: true, startsAt: true, endsAt: true },
				},
			},
		}),
		db
			.select({
				participantId: sessionAttendance.participantId,
				activityId: activitySession.activityId,
				sessionId: activitySession.id,
				startsAt: activitySession.startsAt,
				endsAt: activitySession.endsAt,
			})
			.from(sessionAttendance)
			.innerJoin(
				activitySession,
				eq(activitySession.id, sessionAttendance.sessionId),
			)
			.innerJoin(activity, eq(activity.id, activitySession.activityId))
			.where(
				and(
					eq(activity.projectId, input.eventId),
					scoped
						? inArray(
								sessionAttendance.participantId,
								participantIds,
							)
						: undefined,
				),
			),
		db
			.select({
				participantId: participantOnActivity.participantId,
				activityId: participantOnActivity.activityId,
				role: participantOnActivity.role,
			})
			.from(participantOnActivity)
			.innerJoin(
				activity,
				eq(activity.id, participantOnActivity.activityId),
			)
			.where(
				and(
					eq(activity.projectId, input.eventId),
					scoped
						? inArray(
								participantOnActivity.participantId,
								participantIds,
							)
						: undefined,
				),
			),
		db
			.select({
				participantId: speaker.participantId,
				activityId: speakerOnActivity.activityId,
			})
			.from(speaker)
			.innerJoin(
				speakerOnActivity,
				eq(speakerOnActivity.speakerId, speaker.id),
			)
			.where(
				and(
					eq(speaker.projectId, input.eventId),
					scoped
						? inArray(speaker.participantId, participantIds)
						: undefined,
				),
			),
		db
			.select({
				participantId: participantCheckin.participantId,
				day: participantCheckin.day,
				checkedInAt: participantCheckin.checkedInAt,
			})
			.from(participantCheckin)
			.where(
				and(
					eq(participantCheckin.projectId, input.eventId),
					scoped
						? inArray(
								participantCheckin.participantId,
								participantIds,
							)
						: undefined,
				),
			),
		db
			.select({
				id: eventCertificate.id,
				userId: eventCertificate.userId,
				kind: eventCertificate.kind,
				scope: eventCertificate.scope,
				activityId: eventCertificate.activityId,
			})
			.from(eventCertificate)
			.where(
				and(
					eq(eventCertificate.projectId, input.eventId),
					isNull(eventCertificate.revokedAt),
					scoped
						? inArray(eventCertificate.userId, userIds)
						: undefined,
				),
			),
	]);

	return {
		project: projectRow,
		participants,
		activities,
		attendanceRows,
		enrollments,
		speakers,
		checkins,
		activeCertificates,
	};
}

export type CertificateCandidateContext = Awaited<
	ReturnType<typeof loadCertificateCandidateContext>
>;

export async function buildCertificateCandidates(
	input: CertificateCandidatesInput,
	context?: CertificateCandidateContext,
): Promise<CertificateCandidatesResult> {
	const data = context ?? (await loadCertificateCandidateContext(input));
	const {
		project: projectRow,
		participants,
		activities,
		attendanceRows,
		enrollments,
		speakers,
		checkins,
		activeCertificates,
	} = data;

	const settings = parseCertificateSettings(projectRow.certificateSettings);
	const timeZone = eventTimeZone(projectRow);

	const monitors = enrollments.filter((row) => row.role === "monitor");
	// Quem monitora uma atividade não é participante dela: presenças restantes
	// de um vínculo convertido não entram na carga nem nos presentes.
	const attendance = excludeMonitorAttendance(attendanceRows, enrollments);

	const activityById = new Map<string, ActivityRow>(
		activities.map((row) => [row.id, row]),
	);
	const participantById = new Map(
		participants.map((row) => [row.id, row] as const),
	);
	const sessionsByActivity = new Map(
		activities.map((row) => [
			row.id,
			row.sessions.map((session) => ({
				activityId: row.id,
				startsAt: session.startsAt,
				endsAt: session.endsAt,
			})),
		]),
	);
	const attendanceByParticipant = groupBy(
		attendance,
		(row) => row.participantId,
	);
	const checkinsByParticipant = groupBy(checkins, (row) => row.participantId);
	const activeCertificatesByUser = groupBy(
		activeCertificates,
		(row) => row.userId,
	);
	const enrollmentsByParticipant = groupBy(
		enrollments,
		(row) => row.participantId,
	);
	const attendedActivityIdsByParticipant = new Map<string, Set<string>>();
	for (const row of attendance) {
		const set =
			attendedActivityIdsByParticipant.get(row.participantId) ??
			new Set<string>();
		set.add(row.activityId);
		attendedActivityIdsByParticipant.set(row.participantId, set);
	}
	const periodLabels = new Map(
		settings.reception.periods.map((period) => [period.id, period.label]),
	);

	const overlapFor = (
		userId: string,
		kind: CertificateKind,
		activityId: string | null,
	): CertificateCandidateOverlap => {
		const rows = (activeCertificatesByUser.get(userId) ?? []).filter(
			(row) => row.kind === kind,
		);
		const activityCertificateIds = rows
			.filter((row) => row.scope === "activity")
			.map((row) => row.id);
		return {
			hasEventCertificate: rows.some((row) => row.scope === "event"),
			activityCertificateIds,
			hasActivityCertificate: Boolean(
				activityId &&
				rows.some(
					(row) =>
						row.scope === "activity" &&
						row.activityId === activityId,
				),
			),
			hasReceptionCertificate: rows.some(
				(row) => row.scope === "reception",
			),
		};
	};

	// Modo restrito aplicado ao evento: a regra vive em `exclusivityReason`,
	// para prévia e servidor recusarem com a mesma frase.
	const exclusivity = (
		overlap: CertificateCandidateOverlap,
		scope: CertificateScope,
	) => exclusivityReason(overlap, scope, settings.overlapPolicy);

	// Certificado ativo do mesmo tipo/escopo/atividade: a unicidade do banco
	// já impede duplicar, então a prévia precisa marcar como inelegível em vez
	// de oferecer a emissão e depois ignorar em silêncio.
	const alreadyIssuedFor = (
		overlap: CertificateCandidateOverlap,
		scope: CertificateScope,
	) => {
		if (scope === "event") return overlap.hasEventCertificate;
		if (scope === "reception") return overlap.hasReceptionCertificate;
		return overlap.hasActivityCertificate;
	};

	const notCountedFor = (participantId: string) => {
		const attended =
			attendedActivityIdsByParticipant.get(participantId) ??
			new Set<string>();
		return (enrollmentsByParticipant.get(participantId) ?? [])
			.filter(
				(row) =>
					row.role === "participant" && !attended.has(row.activityId),
			)
			.flatMap((row) => {
				const act = activityById.get(row.activityId);
				return act
					? [
							{
								activityId: act.id,
								title: act.name,
								workloadMinutes: activityMinutes(act),
							},
						]
					: [];
			});
	};

	const participantWorkload = (participantId: string) => {
		const rows = attendanceByParticipant.get(participantId) ?? [];
		const records = rows.flatMap((row) => {
			const act = activityById.get(row.activityId);
			if (!act) return [];
			return [
				{
					activityId: act.id,
					activityName: act.name,
					category: act.category,
					declaredWorkloadHours: act.workload,
					sessionId: row.sessionId,
					startsAt: row.startsAt,
					endsAt: row.endsAt,
				},
			];
		});
		return computeWorkloadFromRecords({
			event: {
				startDate: projectRow.startDate,
				endDate: projectRow.endDate,
				timeZone,
			},
			attendance: records,
			sessionsByActivity,
			checkins: (checkinsByParticipant.get(participantId) ?? []).map(
				(row) => ({ day: row.day, checkedInAt: row.checkedInAt }),
			),
			reception:
				settings.reception.mode === "periods"
					? {
							mode: "periods",
							periods: settings.reception.periods,
						}
					: {
							mode: "fixed",
							fixedMinutesPerDay:
								settings.reception.fixedMinutesPerDay,
						},
			receptionRequiresActivity: settings.reception.requiresActivity,
			minimumWorkload: {
				enabled: settings.minimumWorkload.enabled,
				minutes: settings.minimumWorkload.minutes,
			},
		});
	};

	const selectedActivity =
		input.activityId && activityById.get(input.activityId)
			? activityById.get(input.activityId)!
			: null;

	if (input.scope === "activity" && !selectedActivity) {
		return {
			project: projectRow,
			settings,
			candidates: [],
		};
	}

	if (input.scope === "reception") {
		// A recepção não é uma atividade: o documento cobre apenas as horas de
		// presença no evento, como parte do total — e o texto é o do certificado
		// do evento (`templateScopeForIssueScope`).
		if (input.kind !== "participant") {
			return { project: projectRow, settings, candidates: [] };
		}
		const candidates = participants.map((row) => {
			const workload = participantWorkload(row.id);
			const minutes = workload.reception.reduce(
				(total, credit) => total + credit.minutes,
				0,
			);
			const overlap = overlapFor(row.userId, "participant", null);
			const blocked = exclusivity(overlap, "reception");
			const alreadyIssued = alreadyIssuedFor(overlap, "reception");
			return {
				userId: row.userId,
				participantId: row.id,
				holderName: eventDisplayName(row),
				kind: "participant" as const,
				scope: "reception" as const,
				activityId: null,
				activityTitle: CERTIFICATE_RECEPTION_TITLE,
				roleLabel: "participante",
				workloadMinutes: minutes,
				...resolveCertificateEligibility({
					alreadyIssued,
					blocked,
					missingWorkload:
						minutes > 0
							? null
							: workload.receptionNeedsActivity
								? "As horas de participação só contam para quem assistiu a alguma atividade."
								: "Sem horas de participação.",
				}),
				// Uma linha só, com as datas do evento: é o que o PDF imprime
				// em `{{activities}}` e no breakdown.
				activities:
					minutes > 0
						? [
								{
									id: CERTIFICATE_RECEPTION_ACTIVITY_ID,
									title: CERTIFICATE_RECEPTION_TITLE,
									type: CERTIFICATE_RECEPTION_ACTIVITY_ID,
									dateStart:
										projectRow.startDate.toISOString(),
									dateEnd: projectRow.endDate.toISOString(),
									durationMinutes: minutes,
								},
							]
						: [],
				reception: receptionCredits(workload.reception, periodLabels),
				notCountedActivities: [],
				overlap,
			};
		});
		return {
			project: projectRow,
			settings,
			candidates: sortCertificateCandidates(
				candidates,
				input.sort ?? "name_asc",
			),
		};
	}

	if (input.kind === "participant") {
		if (input.scope === "activity") {
			// Lista vazia = todas as atividades; sem carga não há documento.
			if (
				!allowsPerActivityParticipant(settings, selectedActivity!.id) ||
				activityMinutes(selectedActivity!) === 0
			) {
				return { project: projectRow, settings, candidates: [] };
			}
			const attended = new Set(
				attendance
					.filter((row) => row.activityId === selectedActivity!.id)
					.map((row) => row.participantId),
			);
			const candidates = participants
				.filter((row) => attended.has(row.id))
				.map((row) => {
					const overlap = overlapFor(
						row.userId,
						"participant",
						selectedActivity!.id,
					);
					const blocked = exclusivity(overlap, "activity");
					const alreadyIssued = alreadyIssuedFor(overlap, "activity");
					return {
						userId: row.userId,
						participantId: row.id,
						holderName: eventDisplayName(row),
						kind: "participant" as const,
						scope: "activity" as const,
						activityId: selectedActivity!.id,
						activityTitle: selectedActivity!.name,
						roleLabel: "participante",
						workloadMinutes: activityMinutes(selectedActivity!),
						...resolveCertificateEligibility({
							alreadyIssued,
							blocked,
						}),
						activities: [candidateActivity(selectedActivity!)],
						reception: [],
						notCountedActivities: [],
						overlap,
					};
				});
			return {
				project: projectRow,
				settings,
				candidates: sortCertificateCandidates(
					candidates,
					input.sort ?? "name_asc",
				),
			};
		}

		const candidates = participants.map((row) => {
			const workload = participantWorkload(row.id);
			const minimumMet =
				!settings.minimumWorkload.enabled ||
				workload.totalMinutes >= settings.minimumWorkload.minutes;
			// Certificado de zero minuto não é documento: com o piso da
			// participação, quem só passou no credenciamento chega aqui sem carga.
			const hasWorkload = workload.totalMinutes > 0;
			const overlap = overlapFor(row.userId, "participant", null);
			const blocked = exclusivity(overlap, "event");
			const alreadyIssued = alreadyIssuedFor(overlap, "event");
			return {
				userId: row.userId,
				participantId: row.id,
				holderName: eventDisplayName(row),
				kind: "participant" as const,
				scope: "event" as const,
				activityId: null,
				activityTitle: null,
				roleLabel: "participante",
				workloadMinutes: workload.totalMinutes,
				...resolveCertificateEligibility({
					alreadyIssued,
					blocked,
					missingWorkload: hasWorkload
						? null
						: workload.receptionNeedsActivity
							? "As horas de participação só contam para quem assistiu a alguma atividade."
							: "Sem carga horária registrada.",
					belowMinimum: !minimumMet,
				}),
				activities: workload.activities.flatMap((item) => {
					const act = activityById.get(item.activityId);
					return act ? [candidateActivity(act)] : [];
				}),
				reception: receptionCredits(workload.reception, periodLabels),
				notCountedActivities: notCountedFor(row.id),
				receptionNeedsActivity: workload.receptionNeedsActivity,
				overlap,
			};
		});
		return {
			project: projectRow,
			settings,
			candidates: sortCertificateCandidates(
				candidates,
				input.sort ?? "name_asc",
			),
		};
	}

	if (input.kind === "monitor") {
		const filtered = monitors.filter(
			(row) =>
				input.scope === "event" || row.activityId === input.activityId,
		);
		const grouped = groupBy(filtered, (row) => row.participantId);
		const candidates = [...grouped.entries()].flatMap(
			([participantId, rows]) => {
				const person = participantById.get(participantId);
				if (!person) return [];
				const activityIds = [
					...new Set(rows.map((row) => row.activityId)),
				];
				const acts = activityIds
					.map((id) => activityById.get(id))
					.filter((row): row is ActivityRow => Boolean(row));
				const certificateActivityId =
					input.scope === "activity"
						? (input.activityId ?? null)
						: null;
				const overlap = overlapFor(
					person.userId,
					"monitor",
					certificateActivityId,
				);
				const blocked = exclusivity(overlap, input.scope);
				const alreadyIssued = alreadyIssuedFor(overlap, input.scope);
				return [
					{
						userId: person.userId,
						participantId,
						holderName: eventDisplayName(person),
						kind: "monitor" as const,
						scope: input.scope,
						activityId: certificateActivityId,
						activityTitle:
							input.scope === "activity"
								? (selectedActivity?.name ?? null)
								: null,
						roleLabel: "monitor",
						workloadMinutes: acts.reduce(
							(total, row) => total + activityMinutes(row),
							0,
						),
						...resolveCertificateEligibility({
							alreadyIssued,
							blocked,
						}),
						activities: acts.map(candidateActivity),
						reception: [],
						notCountedActivities: [],
						overlap,
					},
				];
			},
		);
		return {
			project: projectRow,
			settings,
			candidates: sortCertificateCandidates(
				candidates,
				input.sort ?? "name_asc",
			),
		};
	}

	const filteredSpeakers = speakers.filter(
		(row) =>
			row.participantId !== null &&
			(input.scope === "event" || row.activityId === input.activityId),
	);
	const grouped = groupBy(filteredSpeakers, (row) => row.participantId!);
	const candidates = [...grouped.entries()].flatMap(
		([participantId, rows]) => {
			const person = participantById.get(participantId);
			if (!person) return [];
			const activityIds = [...new Set(rows.map((row) => row.activityId))];
			const acts = activityIds
				.map((id) => activityById.get(id))
				.filter((row): row is ActivityRow => Boolean(row));
			const first = acts[0];
			const certificateActivityId =
				input.scope === "activity" ? (input.activityId ?? null) : null;
			const overlap = overlapFor(
				person.userId,
				"speaker",
				certificateActivityId,
			);
			const blocked = exclusivity(overlap, input.scope);
			const alreadyIssued = alreadyIssuedFor(overlap, input.scope);
			return [
				{
					userId: person.userId,
					participantId,
					holderName: eventDisplayName(person),
					kind: "speaker" as const,
					scope: input.scope,
					activityId: certificateActivityId,
					activityTitle:
						input.scope === "activity"
							? (selectedActivity?.name ?? null)
							: null,
					roleLabel:
						input.scope === "activity" && first
							? (settings.roleMap[
									first.category as keyof typeof settings.roleMap
								]?.role ?? "palestrante")
							: "palestrante",
					workloadMinutes: acts.reduce(
						(total, row) => total + activityMinutes(row),
						0,
					),
					...resolveCertificateEligibility({
						alreadyIssued,
						blocked,
					}),
					activities: acts.map(candidateActivity),
					reception: [],
					notCountedActivities: [],
					overlap,
				},
			];
		},
	);
	return {
		project: projectRow,
		settings,
		candidates: sortCertificateCandidates(
			candidates,
			input.sort ?? "name_asc",
		),
	};
}
