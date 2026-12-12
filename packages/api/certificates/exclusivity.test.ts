import { describe, expect, it } from "vitest";

import {
	exclusivityReason,
	hasPartialCertificate,
	type CertificateCandidateOverlap,
} from "./candidates";

function overlap(
	patch: Partial<CertificateCandidateOverlap> = {},
): CertificateCandidateOverlap {
	return {
		hasEventCertificate: false,
		activityCertificateIds: [],
		hasActivityCertificate: false,
		hasReceptionCertificate: false,
		...patch,
	};
}

describe("hasPartialCertificate", () => {
	it("conta o certificado de participação no evento", () => {
		expect(
			hasPartialCertificate(overlap({ hasReceptionCertificate: true })),
		).toBe(true);
	});

	it("conta os certificados por atividade", () => {
		expect(
			hasPartialCertificate(overlap({ activityCertificateIds: ["c1"] })),
		).toBe(true);
	});

	it("não conta o total nem a ausência de documentos", () => {
		expect(
			hasPartialCertificate(overlap({ hasEventCertificate: true })),
		).toBe(false);
		expect(hasPartialCertificate(overlap())).toBe(false);
	});
});

/**
 * O total e as partes se excluem nas duas direções. Se este teste quebrar, a
 * mesma pessoa volta a acumular documentos que somam as mesmas horas.
 */
describe("exclusivityReason", () => {
	it("bloqueia o total quando já existe documento de parte", () => {
		expect(
			exclusivityReason(
				overlap({ activityCertificateIds: ["c1"] }),
				"event",
				"block",
			),
		).toBe("Já possui outro documento deste evento.");
		expect(
			exclusivityReason(
				overlap({ hasReceptionCertificate: true }),
				"event",
				"block",
			),
		).toBe("Já possui outro documento deste evento.");
	});

	it("bloqueia as partes quando já existe o total", () => {
		const comTotal = overlap({ hasEventCertificate: true });
		expect(exclusivityReason(comTotal, "reception", "block")).toBe(
			"Já possui o total do evento.",
		);
		expect(exclusivityReason(comTotal, "activity", "block")).toBe(
			"Já possui o total do evento.",
		);
	});

	it("libera quando não há documento do mesmo tipo", () => {
		expect(exclusivityReason(overlap(), "event", "block")).toBeNull();
		expect(exclusivityReason(overlap(), "reception", "block")).toBeNull();
		expect(exclusivityReason(overlap(), "activity", "block")).toBeNull();
	});

	it("não restringe nada fora do modo restrito", () => {
		expect(
			exclusivityReason(
				overlap({
					hasEventCertificate: true,
					hasReceptionCertificate: true,
				}),
				"event",
				"allow",
			),
		).toBeNull();
		expect(
			exclusivityReason(
				overlap({ hasEventCertificate: true }),
				"activity",
				"allow",
			),
		).toBeNull();
	});
});
