import { NextRequest } from "next/server";

import { afterEach, describe, expect, it, vi } from "vitest";

const identity = vi.hoisted(() => ({
	value: null as null | {
		certificateDer: Uint8Array;
		fingerprintSha256: string;
	},
	failure: null as null | Error,
}));

vi.mock("@verific/api/signatures/signing-identity", () => ({
	loadSigningIdentity: async () => {
		if (identity.failure) throw identity.failure;
		return identity.value;
	},
}));

import { GET } from "./route";

function request(headers: Record<string, string> = {}) {
	return new NextRequest("http://localhost/api/signing-certificate", {
		headers,
	});
}

const DER = new Uint8Array([0x30, 0x82, 0x03, 0x09]);

afterEach(() => {
	identity.value = null;
	identity.failure = null;
});

/**
 * Este arquivo existe por dois motivos que já morderam: a rota precisa
 * responder 503 (e não explodir) quando não há identidade configurada, e o
 * `ETag` é o próprio fingerprint — quem baixa duas vezes o mesmo `.cer` recebe
 * `304` em vez do arquivo de novo.
 */
describe("/api/signing-certificate", () => {
	it("devolve 503 quando a identidade não está configurada", async () => {
		const response = await GET(request());

		expect(response.status).toBe(503);
	});

	it("devolve 503 também quando carregar a identidade lança", async () => {
		identity.failure = new Error("SIGNING_IDENTITY_P12 ausente");

		const response = await GET(request());

		expect(response.status).toBe(503);
	});

	it("serve o DER com o fingerprint no cabeçalho", async () => {
		identity.value = {
			certificateDer: DER,
			fingerprintSha256: "abc123",
		};

		const response = await GET(request());

		expect(response.status).toBe(200);
		expect(response.headers.get("content-type")).toBe(
			"application/pkix-cert",
		);
		expect(response.headers.get("etag")).toBe('"abc123"');
		expect(response.headers.get("x-certificate-sha256")).toBe("abc123");
		expect(new Uint8Array(await response.arrayBuffer())).toEqual(DER);
	});

	it("responde 304 quando o cliente já tem o mesmo certificado", async () => {
		identity.value = {
			certificateDer: DER,
			fingerprintSha256: "abc123",
		};

		const response = await GET(request({ "if-none-match": '"abc123"' }));

		expect(response.status).toBe(304);
		expect(response.headers.get("etag")).toBe('"abc123"');
	});
});
