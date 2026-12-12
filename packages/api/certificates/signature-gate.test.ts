import { beforeEach, describe, expect, it, vi } from "vitest";

import { defaultCertificateSettings } from "@verific/drizzle/certificate-settings";

const countOutstanding = vi.fn();

vi.mock("../signatures/requests", () => ({
	countOutstandingSignatureRequests: (projectId: string) =>
		countOutstanding(projectId),
}));

const { assertCertificateSignatureGate } = await import("./signature-gate");

function settings(mode: "none" | "collect" | "required") {
	return { ...defaultCertificateSettings(), signaturePolicy: { mode } };
}

describe("portão de assinatura na emissão", () => {
	beforeEach(() => {
		countOutstanding.mockReset();
		countOutstanding.mockResolvedValue(0);
	});

	it("não consulta o banco quando a política é `none`", async () => {
		await assertCertificateSignatureGate({
			projectId: "p1",
			settings: settings("none"),
		});
		expect(countOutstanding).not.toHaveBeenCalled();
	});

	it("não trava com `collect`, mesmo com convite pendente", async () => {
		countOutstanding.mockResolvedValue(3);
		await assertCertificateSignatureGate({
			projectId: "p1",
			settings: settings("collect"),
		});
		expect(countOutstanding).not.toHaveBeenCalled();
	});

	it("libera com `required` quando todas as assinaturas chegaram", async () => {
		await expect(
			assertCertificateSignatureGate({
				projectId: "p1",
				settings: settings("required"),
			}),
		).resolves.toBeUndefined();
		expect(countOutstanding).toHaveBeenCalledWith("p1");
	});

	it("trava com `required` enquanto faltar assinatura", async () => {
		countOutstanding.mockResolvedValue(2);
		await expect(
			assertCertificateSignatureGate({
				projectId: "p1",
				settings: settings("required"),
			}),
		).rejects.toThrow(/Faltam 2 assinaturas/);
	});

	it("usa singular com uma assinatura faltando", async () => {
		countOutstanding.mockResolvedValue(1);
		await expect(
			assertCertificateSignatureGate({
				projectId: "p1",
				settings: settings("required"),
			}),
		).rejects.toThrow(/Falta 1 assinatura/);
	});

	it("fala com o titular em vez de pedir que ele assine", async () => {
		countOutstanding.mockResolvedValue(2);
		await expect(
			assertCertificateSignatureGate({
				projectId: "p1",
				settings: settings("required"),
				audience: "holder",
			}),
		).rejects.toThrow(/fale com a organização/);
	});
});
