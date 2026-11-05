import { db } from "@verific/drizzle";
import {
	parseCertificateSettings,
	type CertificateSettings,
} from "@verific/drizzle/certificate-settings";
import type { CertificateSnapshot } from "@verific/drizzle/certificate-template";
import { and, eq } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	participant,
	participantCheckin,
	participantOnActivity,
	project,
	sessionAttendance,
	speaker,
	speakerOnActivity,
} from "@verific/drizzle/schema";
import { eventTimeZone } from "@verific/drizzle/time";

import { computeWorkloadFromRecords } from "./workload";

export type CertificateKind = "participant" | "monitor" | "speaker";
export type CertificateScope = "event" | "activity";

export type CandidateActivity = CertificateSnapshot["activities"][number];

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
	reason: string | null;
	activities: CandidateActivity[];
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

function activityMinutes(row: ActivityRow): number {
	if (row.workload !== null && row.workload > 0) {
		return Math.round(row.workload * 60);
	}
	return row.sessions.reduce((total, session) => {
		const ms = session.endsAt.getTime() - session.startsAt.getTime();
		return total + (ms > 0 ? Math.round(ms / 60_000) : 0);
	}, 0);
}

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

export function eventDisplayName(row: {
	displayName: string | null;
	user: { name: string };
}): string {
	return row.displayName?.trim() || row.user.name;
}

function sortByName(candidates: CertificateCandidate[]) {
	return candidates.sort((a, b) =>
		a.holderName.localeCompare(b.holderName, "pt-BR"),
	);
}

export async function buildCertificateCandidates(input: {
	eventId: string;
	kind: CertificateKind;
	scope: CertificateScope;
	activityId?: string | null;
}): Promise<CertificateCandidatesResult> {
	const projectRow = await db.query.project.findFirst({
		where: eq(project.id, input.eventId),
		columns: {
			id: true,
			name: true,
			startDate: true,
			endDate: true,
			isArchived: true,
			certificateSettings: true,
		},
	});
	if (!projectRow) throw new Error("Evento não encontrado.");

	const settings = parseCertificateSettings(projectRow.certificateSettings);
	const timeZone = eventTimeZone(projectRow);

	const [participants, activities, attendance, monitors, speakers, checkins] =
		await Promise.all([
			db.query.participant.findMany({
				where: eq(participant.projectId, input.eventId),
				columns: { id: true, userId: true, displayName: true },
				with: { user: { columns: { name: true } } },
			}),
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
				.innerJoin(
					activity,
					eq(activity.id, activitySession.activityId),
				)
				.where(eq(activity.projectId, input.eventId)),
			db
				.select({
					participantId: participantOnActivity.participantId,
					activityId: participantOnActivity.activityId,
				})
				.from(participantOnActivity)
				.innerJoin(
					activity,
					eq(activity.id, participantOnActivity.activityId),
				)
				.where(
					and(
						eq(activity.projectId, input.eventId),
						eq(participantOnActivity.role, "monitor"),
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
				.where(eq(speaker.projectId, input.eventId)),
			db
				.select({
					participantId: participantCheckin.participantId,
					day: participantCheckin.day,
					checkedInAt: participantCheckin.checkedInAt,
				})
				.from(participantCheckin)
				.where(eq(participantCheckin.projectId, input.eventId)),
		]);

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

	if (input.kind === "participant") {
		if (input.scope === "activity") {
			if (
				!settings.perActivityParticipantActivityIds.includes(
					selectedActivity!.id,
				)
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
				.map((row) => ({
					userId: row.userId,
					participantId: row.id,
					holderName: eventDisplayName(row),
					kind: "participant" as const,
					scope: "activity" as const,
					activityId: selectedActivity!.id,
					activityTitle: selectedActivity!.name,
					roleLabel: "participante",
					workloadMinutes: activityMinutes(selectedActivity!),
					eligible: true,
					reason: null,
					activities: [candidateActivity(selectedActivity!)],
				}));
			return {
				project: projectRow,
				settings,
				candidates: sortByName(candidates),
			};
		}

		const candidates = participants.map((row) => {
			const workload = participantWorkload(row.id);
			const minimumMet =
				!settings.minimumWorkload.enabled ||
				workload.totalMinutes >= settings.minimumWorkload.minutes;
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
				eligible: minimumMet,
				reason: minimumMet
					? null
					: "Carga horária mínima não atingida.",
				activities: workload.activities.flatMap((item) => {
					const act = activityById.get(item.activityId);
					return act ? [candidateActivity(act)] : [];
				}),
			};
		});
		return {
			project: projectRow,
			settings,
			candidates: sortByName(candidates),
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
				return [
					{
						userId: person.userId,
						participantId,
						holderName: eventDisplayName(person),
						kind: "monitor" as const,
						scope: input.scope,
						activityId:
							input.scope === "activity"
								? (input.activityId ?? null)
								: null,
						activityTitle:
							input.scope === "activity"
								? (selectedActivity?.name ?? null)
								: null,
						roleLabel: "monitor",
						workloadMinutes: acts.reduce(
							(total, row) => total + activityMinutes(row),
							0,
						),
						eligible: true,
						reason: null,
						activities: acts.map(candidateActivity),
					},
				];
			},
		);
		return {
			project: projectRow,
			settings,
			candidates: sortByName(candidates),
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
			return [
				{
					userId: person.userId,
					participantId,
					holderName: eventDisplayName(person),
					kind: "speaker" as const,
					scope: input.scope,
					activityId:
						input.scope === "activity"
							? (input.activityId ?? null)
							: null,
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
					eligible: true,
					reason: null,
					activities: acts.map(candidateActivity),
				},
			];
		},
	);
	return {
		project: projectRow,
		settings,
		candidates: sortByName(candidates),
	};
}
