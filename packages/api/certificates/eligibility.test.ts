import { describe, expect, it } from "vitest";

import {
	CERTIFICATE_ALREADY_ISSUED_REASON,
	CERTIFICATE_BELOW_MINIMUM_REASON,
	resolveCertificateEligibility,
} from "./eligibility";

describe("resolveCertificateEligibility", () => {
	it("marca como elegível só quem não tem motivo", () => {
		expect(
			resolveCertificateEligibility({
				alreadyIssued: false,
				blocked: null,
			}),
		).toEqual({ eligible: true, eligibility: "eligible", reason: null });
	});

	it("já emitido vence sobreposição e falta de carga", () => {
		expect(
			resolveCertificateEligibility({
				alreadyIssued: true,
				blocked: "Já possui o total do evento.",
				missingWorkload: "Sem carga horária registrada.",
				belowMinimum: true,
			}),
		).toEqual({
			eligible: false,
			eligibility: "already_issued",
			reason: CERTIFICATE_ALREADY_ISSUED_REASON,
		});
	});

	it("sobreposição vence falta de carga, e guarda o motivo do bloqueio", () => {
		expect(
			resolveCertificateEligibility({
				alreadyIssued: false,
				blocked: "Já possui outro documento deste evento.",
				missingWorkload: "Sem carga horária registrada.",
			}),
		).toEqual({
			eligible: false,
			eligibility: "overlap_blocked",
			reason: "Já possui outro documento deste evento.",
		});
	});

	it("mantém o texto de cada tela quando falta carga", () => {
		expect(
			resolveCertificateEligibility({
				alreadyIssued: false,
				blocked: null,
				missingWorkload: "Sem horas de participação.",
				belowMinimum: true,
			}),
		).toEqual({
			eligible: false,
			eligibility: "no_workload",
			reason: "Sem horas de participação.",
		});
	});

	it("trata o piso do evento como situação própria", () => {
		expect(
			resolveCertificateEligibility({
				alreadyIssued: false,
				blocked: null,
				belowMinimum: true,
			}),
		).toEqual({
			eligible: false,
			eligibility: "below_minimum",
			reason: CERTIFICATE_BELOW_MINIMUM_REASON,
		});
	});
});
