import { describe, expect, it } from "vitest";

import { CERTIFICATE_RECEPTION_TITLE } from "@verific/drizzle/certificate-template";
import { zonedInstant } from "@verific/drizzle/time";

import { buildHolderCertificateOffer } from "./holder-offer";

import type { CertificateCandidateContext } from "./candidates";

const TZ = "America/Sao_Paulo";
const PROJECT_ID = "11111111-1111-4111-8111-111111111111";
const USER_ID = "22222222-2222-4222-8222-222222222222";
const PARTICIPANT_ID = "33333333-3333-4333-8333-333333333333";
const ACTIVITY_ID = "44444444-4444-4444-8444-444444444444";
const SESSION_ID = "55555555-5555-4555-8555-555555555555";

const STARTS_AT = zonedInstant("2026-10-26", "10:00", TZ);
const ENDS_AT = zonedInstant("2026-10-26", "12:00", TZ);

function context(input: {
	settings?: Record<string, unknown>;
	enrolled?: boolean;
	attended?: boolean;
	checkinDays?: string[];
	activeCertificates?: CertificateCandidateContext["activeCertificates"];
	monitor?: boolean;
}): CertificateCandidateContext {
	const enrolled = input.enrolled ?? true;
	const attended = input.attended ?? true;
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
				reception: { mode: "fixed", fixedMinutesPerDay: 30 },
				perActivityParticipantActivityIds: [ACTIVITY_ID],
				...input.settings,
			},
		},
		participants: enrolled
			? [
					{
						id: PARTICIPANT_ID,
						userId: USER_ID,
						displayName: "Ana Paula",
						user: { name: "Ana" },
					},
				]
			: [],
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
		attendanceRows: attended
			? [
					{
						participantId: PARTICIPANT_ID,
						activityId: ACTIVITY_ID,
						sessionId: SESSION_ID,
						startsAt: STARTS_AT,
						endsAt: ENDS_AT,
					},
				]
			: [],
		enrollments: input.monitor
			? [
					{
						participantId: PARTICIPANT_ID,
						activityId: ACTIVITY_ID,
						role: "monitor" as const,
					},
				]
			: [],
		speakers: [],
		checkins: (input.checkinDays ?? []).map((day) => ({
			participantId: PARTICIPANT_ID,
			day,
			checkedInAt: zonedInstant(day, "09:00", TZ),
		})),
		activeCertificates: input.activeCertificates ?? [],
	} as CertificateCandidateContext;
}

function offer(preloaded: CertificateCandidateContext) {
	return buildHolderCertificateOffer(
		{ projectId: PROJECT_ID, userId: USER_ID },
		preloaded,
	);
}

describe("buildHolderCertificateOffer", () => {
	it("lista evento, recepção e a atividade assistida", async () => {
		const result = await offer(context({ checkinDays: ["2026-10-26"] }));

		expect(result.enrolled).toBe(true);
		expect(result.holderName).toBe("Ana Paula");
		expect(result.options.map((option) => option.label)).toEqual([
			"Total do evento",
			CERTIFICATE_RECEPTION_TITLE,
			"Minicurso de Rust",
		]);
		// 120 min de atividade + 30 min de recepção do dia com check-in.
		expect(result.totalMinutes).toBe(150);
		expect(result.receptionMinutes).toBe(30);
		expect(result.options.every((option) => option.eligible)).toBe(true);
	});

	it("esconde os escopos que a organização não liberou para o titular", async () => {
		const result = await offer(
			context({
				checkinDays: ["2026-10-26"],
				settings: {
					holderScopes: {
						event: false,
						reception: true,
						activity: false,
					},
				},
			}),
		);

		expect(result.options.map((option) => option.label)).toEqual([
			CERTIFICATE_RECEPTION_TITLE,
		]);
		// A carga apurada continua sendo a do evento inteiro: é ela que a
		// página usa como referência, mesmo com o total fora do ar.
		expect(result.totalMinutes).toBe(150);
	});

	it("não pede confirmação de fechar o que o titular não vê", async () => {
		const result = await offer(
			context({
				checkinDays: ["2026-10-26"],
				settings: {
					holderScopes: {
						event: true,
						reception: false,
						activity: false,
					},
				},
			}),
		);

		expect(result.options.map((option) => option.label)).toEqual([
			"Total do evento",
		]);
		expect(result.options[0]?.closesOtherOptions).toBe(false);
	});

	it("explica o piso de recepção em vez de mostrar horas", async () => {
		const result = await offer(
			context({ attended: false, checkinDays: ["2026-10-26"] }),
		);

		expect(result.totalMinutes).toBe(0);
		expect(result.receptionNeedsActivity).toBe(true);
		const reception = result.options.find(
			(option) => option.scope === "reception",
		);
		expect(reception).toMatchObject({
			workloadMinutes: 0,
			eligible: false,
			reason: "As horas de participação só contam para quem assistiu a alguma atividade.",
		});
	});

	it("informa quantos minutos faltam para a carga mínima", async () => {
		const result = await offer(
			context({
				settings: { minimumWorkload: { enabled: true, minutes: 300 } },
			}),
		);

		// 120 min de atividade + 30 min de recepção do dia com presença.
		expect(result.minimumWorkload).toEqual({
			enabled: true,
			minutes: 300,
			missingMinutes: 150,
		});
		const event = result.options.find((option) => option.scope === "event");
		expect(event).toMatchObject({
			eligible: false,
			reason: "Carga horária mínima não atingida.",
		});
	});

	it("marca o que já foi emitido", async () => {
		const result = await offer(
			context({
				activeCertificates: [
					{
						id: "66666666-6666-4666-8666-666666666666",
						userId: USER_ID,
						kind: "participant",
						scope: "event",
						activityId: null,
					},
				],
			}),
		);

		const event = result.options.find((option) => option.scope === "event");
		expect(event).toMatchObject({
			eligible: false,
			reason: "Já possui este certificado.",
		});
	});

	it("não oferece nada para quem não está inscrito", async () => {
		const result = await offer(context({ enrolled: false }));

		expect(result.enrolled).toBe(false);
		expect(result.options).toEqual([]);
		expect(result.totalMinutes).toBe(0);
	});

	it("expande a monitoria por atividade quando o evento pede", async () => {
		const result = await offer(
			context({
				monitor: true,
				settings: { monitorMode: "per_activity" },
			}),
		);

		const monitor = result.options.filter(
			(option) => option.kind === "monitor",
		);
		expect(monitor.map((option) => option.scope)).toEqual([
			"event",
			"activity",
		]);
		expect(monitor[1]?.activityTitle).toBe("Minicurso de Rust");
	});

	it("lista vazia libera a participação em todas as atividades", async () => {
		const result = await offer(
			context({ settings: { perActivityParticipantActivityIds: [] } }),
		);

		expect(
			result.options.some(
				(option) =>
					option.kind === "participant" &&
					option.scope === "activity",
			),
		).toBe(true);
	});

	it("só oferece participação por atividade das atividades liberadas", async () => {
		const result = await offer(
			context({
				settings: {
					perActivityParticipantActivityIds: [
						"99999999-9999-4999-8999-999999999999",
					],
				},
			}),
		);

		expect(
			result.options.some(
				(option) =>
					option.kind === "participant" &&
					option.scope === "activity",
			),
		).toBe(false);
	});
});
