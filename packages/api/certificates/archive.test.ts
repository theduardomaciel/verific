import { beforeEach, describe, expect, it, vi } from "vitest";

const { envMock } = vi.hoisted(() => ({
	envMock: {
		NODE_ENV: "development",
		CERTIFICATES_ARCHIVE_GATE: "on" as "on" | "off" | undefined,
	},
}));

vi.mock("@verific/env", () => ({ env: envMock }));

import {
	assertCertificateArchiveGate,
	isCertificateArchiveGateEnabled,
} from "./archive";

beforeEach(() => {
	envMock.NODE_ENV = "development";
	envMock.CERTIFICATES_ARCHIVE_GATE = "on";
	vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("certificate archive gate", () => {
	it("exige evento arquivado por padrão", () => {
		expect(() =>
			assertCertificateArchiveGate({ isArchived: false }),
		).toThrowError(/Arquive o evento/);
		expect(() =>
			assertCertificateArchiveGate({ isArchived: true }),
		).not.toThrow();
	});

	it("permite bypass em desenvolvimento quando configurado", () => {
		envMock.CERTIFICATES_ARCHIVE_GATE = "off";
		expect(isCertificateArchiveGateEnabled()).toBe(false);
		expect(() =>
			assertCertificateArchiveGate({ isArchived: false }),
		).not.toThrow();
	});

	it("ignora o bypass em produção", () => {
		envMock.NODE_ENV = "production";
		envMock.CERTIFICATES_ARCHIVE_GATE = "off";
		expect(isCertificateArchiveGateEnabled()).toBe(true);
		expect(() =>
			assertCertificateArchiveGate({ isArchived: false }),
		).toThrowError(/Arquive o evento/);
		expect(console.error).toHaveBeenCalled();
	});
});
