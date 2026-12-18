import { TRPCError } from "@trpc/server";
import { describe, expect, it } from "vitest";

import {
	defaultCertificateSettings,
	parseCertificateSettings,
	type CertificateSettings,
} from "@verific/drizzle/certificate-settings";

import {
	assertSealedSettingsUnchanged,
	changedSealedSettings,
	type CertificateSeal,
} from "./seal";

const openSeal: CertificateSeal = {
	sealed: false,
	certificateCount: 0,
	sealedAt: null,
};
const closedSeal: CertificateSeal = {
	sealed: true,
	certificateCount: 3,
	sealedAt: "2026-02-01T12:00:00.000Z",
};

function withSettings(
	patch: Partial<CertificateSettings>,
): CertificateSettings {
	return { ...defaultCertificateSettings(), ...patch };
}

function captureSealError(input: {
	before: CertificateSettings;
	after: CertificateSettings;
	seal: CertificateSeal;
}): TRPCError {
	try {
		assertSealedSettingsUnchanged(input);
	} catch (error) {
		return error as TRPCError;
	}
	throw new Error("esperava que a mudança fosse recusada");
}

describe("changedSealedSettings", () => {
	it("não acusa mudança nas chaves editáveis", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			issuer: {
				...before.issuer,
				institution: "UFAL",
				modality: "online",
			},
			publicPage: {
				nameMode: "masked",
				allowedFormFieldKeys: ["cpf"],
				maskedFormFieldKeys: ["cpf"],
			},
			notifications: {
				sendAvailable: false,
				sendMinimumNotMet: false,
				sendReadyToIssue: false,
			},
			nameEdit: { allowParticipantEdit: true },
			roleMap: {
				...before.roleMap,
				lecture: { role: "convidada", gender: "f" },
			},
		});

		expect(changedSealedSettings(before, after)).toEqual([]);
	});

	it("acusa troca do modo de emissão", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({ issuance: { mode: "on_demand" } });

		expect(changedSealedSettings(before, after)).toEqual(["issuance"]);
	});

	it("acusa mudança no piso de recepção", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			reception: { ...before.reception, requiresActivity: false },
		});

		expect(changedSealedSettings(before, after)).toEqual(["reception"]);
	});

	it("acusa carga mínima e sobreposição", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			minimumWorkload: { enabled: true, minutes: 600, notify: false },
			overlapPolicy: "allow",
			monitorMode: "per_activity",
		});

		expect(changedSealedSettings(before, after)).toEqual([
			"minimumWorkload",
			"overlapPolicy",
			"monitorMode",
		]);
	});

	it("ignora ordem de chaves e defaults recalculados", () => {
		const before = parseCertificateSettings({});
		const after = parseCertificateSettings({
			reception: { mode: "fixed", fixedMinutesPerDay: 0 },
		});

		expect(changedSealedSettings(before, after)).toEqual([]);
	});

	it("acusa remoção de atividade do certificado por atividade", () => {
		const activityId = "3f1c6f0e-1f4e-4c34-9d2b-1b1e0b0a9c11";
		const before = withSettings({
			perActivityParticipantActivityIds: [activityId],
		});
		const after = withSettings({ perActivityParticipantActivityIds: [] });

		expect(changedSealedSettings(before, after)).toEqual([
			"perActivityParticipantActivityIds",
		]);
	});

	it("acusa deixar de emitir por atividade para todas", () => {
		const activityId = "3f1c6f0e-1f4e-4c34-9d2b-1b1e0b0a9c11";
		const before = withSettings({
			perActivityParticipantAll: true,
			perActivityParticipantActivityIds: [],
		});
		const after = withSettings({
			perActivityParticipantAll: false,
			perActivityParticipantActivityIds: [activityId],
		});

		expect(changedSealedSettings(before, after)).toEqual([
			"perActivityParticipantAll",
			"perActivityParticipantActivityIds",
		]);
	});
});

describe("assertSealedSettingsUnchanged", () => {
	it("libera tudo enquanto o evento não tem certificado", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			issuance: { mode: "on_demand" },
			overlapPolicy: "allow",
		});

		expect(() =>
			assertSealedSettingsUnchanged({ before, after, seal: openSeal }),
		).not.toThrow();
	});

	it("aceita mudanças editáveis em evento selado", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			issuer: { ...before.issuer, institution: "UFAL" },
		});

		expect(() =>
			assertSealedSettingsUnchanged({ before, after, seal: closedSeal }),
		).not.toThrow();
	});

	it("recusa mudança selada com PRECONDITION_FAILED e nomeia as chaves", () => {
		const before = defaultCertificateSettings();
		const after = withSettings({
			issuance: { mode: "on_demand" },
			reception: { ...before.reception, requiresActivity: false },
		});

		const error = captureSealError({ before, after, seal: closedSeal });

		expect(error).toBeInstanceOf(TRPCError);
		expect(error.code).toBe("PRECONDITION_FAILED");
		expect(error.message).toContain("3 certificado(s)");
		expect(error.message).toContain("modo de emissão");
		expect(error.message).toContain("crédito de participação no evento");
		// `TRPCError` embrulha o `cause` recebido, então lemos a chave do
		// objeto em vez de comparar o wrapper inteiro.
		expect(
			(error.cause as { changedKeys?: string[] } | undefined)
				?.changedKeys,
		).toEqual(["issuance", "reception"]);
	});
});
