import { describe, expect, it } from "vitest";

import {
	CERTIFICATE_RECEPTION_ACTIVITY_ID,
	CERTIFICATE_RECEPTION_TITLE,
	type CertificateSnapshot,
} from "@verific/drizzle/certificate-template";

import { fitArtRect, resolveCertificatePlaceholders } from "./pdf";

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
	reception: [],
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

	it("resolve a URL de verificação sem o código", () => {
		const text = resolveCertificatePlaceholders(
			"{{verification_url}}|{{code}}",
			{
				snapshot,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://verific.app.br/validar/ABCDEFGHJKLM",
				issuedAt: "2026-11-01T12:00:00.000Z",
			},
		);

		expect(text).toBe("https://verific.app.br/validar|ABCD-EFGH-JKLM");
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

		expect(text).toBe("na mesa redonda da realizada");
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

	it("resolve campos do formulário e resume atividades longas", () => {
		const withForm = {
			...snapshot,
			formFields: {
				curso: { label: "Curso", value: "Ciência da Computação" },
			},
			activities: [
				...snapshot.activities,
				{
					id: "a2",
					title: "Oficina muito longa que estoura o bloco de texto do certificado",
					type: "workshop",
					dateStart: "2026-10-27T12:00:00.000Z",
					dateEnd: "2026-10-27T13:30:00.000Z",
					durationMinutes: 90,
				},
				{
					id: "a3",
					title: "Outra atividade para forçar o resumo",
					type: "lecture",
					dateStart: "2026-10-28T12:00:00.000Z",
					dateEnd: "2026-10-28T13:30:00.000Z",
					durationMinutes: 90,
				},
			],
		};
		expect(
			resolveCertificatePlaceholders("Estudante de {{curso}}", {
				snapshot: withForm,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://example.com",
				issuedAt: "2026-11-01T12:00:00.000Z",
			}),
		).toBe("Estudante de Ciência da Computação");
		expect(
			resolveCertificatePlaceholders("{{form:curso}}", {
				snapshot: withForm,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://example.com",
				issuedAt: "2026-11-01T12:00:00.000Z",
			}),
		).toBe("Ciência da Computação");
		expect(
			resolveCertificatePlaceholders("{{activities}}", {
				snapshot: withForm,
				code: "ABCDEFGHJKLM",
				verificationUrl: "https://example.com",
				issuedAt: "2026-11-01T12:00:00.000Z",
			}),
		).toBe("3 atividades");
	});

	it("resolve um certificado de recepção sem tipo de atividade conhecido", () => {
		const receptionSnapshot: CertificateSnapshot = {
			...snapshot,
			workloadMinutes: 120,
			roleLabel: "participante",
			activities: [
				{
					id: CERTIFICATE_RECEPTION_ACTIVITY_ID,
					title: CERTIFICATE_RECEPTION_TITLE,
					type: CERTIFICATE_RECEPTION_ACTIVITY_ID,
					dateStart: "2026-10-26T12:00:00.000Z",
					dateEnd: "2026-10-30T12:00:00.000Z",
					durationMinutes: 120,
				},
			],
			reception: [
				{
					day: "2026-10-26",
					minutes: 60,
					reason: "attendance",
					periodLabel: null,
				},
				{
					day: "2026-10-27",
					minutes: 60,
					reason: "attendance",
					periodLabel: null,
				},
			],
		};

		// `"reception"` não existe nem no mapa de papéis nem no de categorias: o
		// gênero cai no masculino e o rótulo é "evento", porque o documento
		// cobre as horas no evento e não uma atividade.
		expect(
			resolveCertificatePlaceholders(
				"{{no_na}} {{activity_type}} — {{activities}} — {{workload}}",
				{
					snapshot: receptionSnapshot,
					code: "ABCDEFGHJKLM",
					verificationUrl: "https://example.com",
					issuedAt: "2026-11-01T12:00:00.000Z",
				},
			),
		).toBe("no evento — Participação no evento — 2 horas");
	});
});

describe("fitArtRect", () => {
	const box = { x: 100, y: 200, width: 200, height: 100 };

	it("contain usa o eixo mais apertado e centraliza", () => {
		expect(fitArtRect(box, { width: 500, height: 500 }, "contain")).toEqual(
			{
				x: 150,
				y: 200,
				width: 100,
				height: 100,
			},
		);
	});

	it("cover amplia até cobrir e deixa o excedente fora da caixa", () => {
		expect(fitArtRect(box, { width: 500, height: 500 }, "cover")).toEqual({
			x: 100,
			y: 150,
			width: 200,
			height: 200,
		});
	});

	it("stretch devolve a caixa como molde", () => {
		expect(fitArtRect(box, { width: 500, height: 500 }, "stretch")).toEqual(
			box,
		);
	});

	it("arte sem dimensão não divide por zero", () => {
		expect(fitArtRect(box, { width: 0, height: 0 }, "cover")).toEqual(box);
	});
});
