import { describe, expect, it } from "vitest";

import { zonedInstant } from "@verific/drizzle/time";

import { buildCertificateInvitationPlan } from "./invitations";

import type { CertificateCandidateContext } from "./candidates";

const TZ = "America/Sao_Paulo";
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const ACTIVITY_ID = "44444444-4444-4444-8444-444444444444";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";

const STARTS_AT = zonedInstant("2026-10-26", "10:00", TZ);
const ENDS_AT = zonedInstant("2026-10-26", "12:00", TZ);

const ANA = {
	userId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
	participantId: "a1111111-1111-4111-8111-111111111111",
};
const BRUNO = {
	userId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
	participantId: "b1111111-1111-4111-8111-111111111111",
};
const CARLA = {
	userId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
	participantId: "c1111111-1111-4111-8111-111111111111",
};

function context(input: {
	settings?: Record<string, unknown>;
	/** Quem assistiu à atividade. */
	attendees?: Array<{ userId: string; participantId: string }>;
	/** Quem tem check-in na recepção do primeiro dia. */
	checkins?: Array<{ userId: string; participantId: string }>;
	/** Quem já tem o certificado do evento emitido. */
	issued?: Array<{ userId: string; participantId: string }>;
}): CertificateCandidateContext {
	const participants = [ANA, BRUNO, CARLA];
	const attendees = input.attendees ?? [ANA, CARLA];
	const checkins = input.checkins ?? [ANA, CARLA];
	const issued = input.issued ?? [CARLA];
	return {
		project: {
			id: PROJECT_ID,
			name: "Semana de Computação",
			startDate: zonedInstant("2026-10-26", "00:00", TZ),
			endDate: zonedInstant("2026-10-28", "23:59", TZ),
			isArchived: true,
			logoUrl: null,
			largeLogoUrl: null,
			primaryColor: null,
			secondaryColor: null,
			theme: null,
			certificateSettings: {
				issuance: { mode: "on_demand" },
				reception: { mode: "fixed", fixedMinutesPerDay: 30 },
				perActivityParticipantActivityIds: [ACTIVITY_ID],
				...input.settings,
			},
		},
		participants: participants.map((row) => ({
			id: row.participantId,
			userId: row.userId,
			displayName: null,
			user: { name: `Pessoa ${row.userId.slice(0, 1).toUpperCase()}` },
		})),
		activities: [
			{
				id: ACTIVITY_ID,
				name: "Minicurso de Rust",
				category: "course",
				workload: 2,
				sessions: [
					{ id: SESSION_ID, startsAt: STARTS_AT, endsAt: ENDS_AT },
				],
			},
		],
		attendanceRows: attendees.map((row) => ({
			participantId: row.participantId,
			activityId: ACTIVITY_ID,
			sessionId: SESSION_ID,
			startsAt: STARTS_AT,
			endsAt: ENDS_AT,
		})),
		enrollments: [],
		speakers: [],
		checkins: checkins.map((row) => ({
			participantId: row.participantId,
			day: "2026-10-26",
			checkedInAt: zonedInstant("2026-10-26", "09:00", TZ),
		})),
		activeCertificates: issued.map((row) => ({
			id: `cert-${row.participantId}`,
			userId: row.userId,
			kind: "participant" as const,
			scope: "event" as const,
			activityId: null,
		})),
	} as CertificateCandidateContext;
}

describe("buildCertificateInvitationPlan", () => {
	it("convida quem pode emitir e separa quem já tem e quem não tem carga", async () => {
		const plan = await buildCertificateInvitationPlan(
			{ eventId: PROJECT_ID },
			context({}),
		);

		expect(plan.event.issuanceMode).toBe("on_demand");
		expect(plan.counts).toEqual({
			eligible: 1,
			alreadyIssued: 1,
			ineligible: 1,
		});
		expect(plan.recipients).toHaveLength(1);
		expect(plan.recipients[0]).toMatchObject({
			userId: ANA.userId,
			participantId: ANA.participantId,
			holderName: "Pessoa A",
		});
		// Evento, recepção e o minicurso liberado.
		expect(plan.recipients[0]?.optionCount).toBe(3);
	});

	/**
	 * Quem não atinge a carga mínima do evento ainda pode emitir o documento de
	 * uma atividade. Convidar só pelo documento do evento deixaria essa pessoa
	 * de fora — e é justamente ela que precisa do convite.
	 */
	it("convida quem só pode emitir um documento por atividade", async () => {
		const plan = await buildCertificateInvitationPlan(
			{ eventId: PROJECT_ID },
			context({
				attendees: [ANA],
				checkins: [],
				issued: [],
				settings: {
					// Sem recepção: sobra o documento do minicurso, que é a
					// única coisa que a Ana pode emitir.
					reception: { mode: "fixed", fixedMinutesPerDay: 0 },
					minimumWorkload: { enabled: true, minutes: 300 },
				},
			}),
		);

		expect(plan.counts.eligible).toBe(1);
		expect(plan.recipients[0]?.userId).toBe(ANA.userId);
		expect(plan.recipients[0]?.optionCount).toBe(1);
	});

	/**
	 * O piso da recepção: check-in no credenciamento sem nenhuma atividade não
	 * gera documento, então também não gera convite.
	 */
	it("não convida quem só passou na recepção", async () => {
		const plan = await buildCertificateInvitationPlan(
			{ eventId: PROJECT_ID },
			context({
				attendees: [],
				checkins: [BRUNO],
				issued: [],
			}),
		);

		expect(plan.counts).toEqual({
			eligible: 0,
			alreadyIssued: 0,
			ineligible: 3,
		});
		expect(plan.recipients).toEqual([]);
	});

	it("não repete a mesma pessoa na rodada", async () => {
		const plan = await buildCertificateInvitationPlan(
			{ eventId: PROJECT_ID },
			context({}),
		);

		const userIds = plan.recipients.map((recipient) => recipient.userId);
		expect(new Set(userIds).size).toBe(userIds.length);
	});
});
