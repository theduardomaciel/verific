import { describe, expect, it } from "vitest";

import type { CertificateSnapshot } from "@verific/drizzle/certificate-template";

import { resolveCertificatePlaceholders } from "./pdf";

const snapshot: CertificateSnapshot = {
	holderName: "Ana Paula de Souza",
	workloadMinutes: 90,
	roleLabel: "integrante",
	formFields: {},
	activities: [
		{
			id: "a1",
			title: "Mesa Redonda",
			type: "round-table",
			dateStart: "2026-10-26T12:00:00.000Z",
			dateEnd: "2026-10-26T13:30:00.000Z",
			durationMinutes: 90,
		},
	],
	event: {
		name: "Semana de Computação",
		startDate: "2026-10-26T12:00:00.000Z",
		endDate: "2026-10-30T12:00:00.000Z",
		institution: "UFAL",
		edition: "8ª",
		acronym: "Secomp",
		modality: "presencial",
	},
	overrides: {},
};

describe("resolveCertificatePlaceholders", () => {
	it("resolve dados da pessoa, evento e atividade", () => {
		const text = resolveCertificatePlaceholders(
			"{{participant_name}} — {{workload}} — {{activity_title}}",
			{
				snapshot,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://verific.app.br/validar/ABCDEFGHJKLM",
				issuedAt: "2026-11-01T12:00:00.000Z",
			},
		);

		expect(text).toBe(
			"Ana Paula de Souza — 1 hora e 30 minutos — Mesa Redonda",
		);
	});

	it("deriva artigos e concordância do tipo da atividade", () => {
		const text = resolveCertificatePlaceholders(
			"{{no_na}} {{activity_type}} {{do_da}} {{realizado}}",
			{
				snapshot,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://example.com",
				issuedAt: "2026-11-01T12:00:00.000Z",
			},
		);

		expect(text).toBe("na round-table da realizada");
	});

	it("remove marcação de negrito e espaços repetidos", () => {
		expect(
			resolveCertificatePlaceholders(
				"  **Olá**   {{participant_name}}  ",
				{
					snapshot,
					code: "ABCDEFGHJKLM",
					verificationUrl: "https://example.com",
					issuedAt: "2026-11-01T12:00:00.000Z",
				},
			),
		).toBe("**Olá** Ana Paula de Souza");
	});
});
