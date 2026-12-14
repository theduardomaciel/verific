import { describe, expect, it } from "vitest";

import {
	buildSignatureToken,
	deviceFingerprint,
	generateShortCode,
	isSignatureTokenValid,
	maskCpf,
	maskEmail,
	normalizeCpf,
	normalizeEmail,
	parseSignatureToken,
	tokenFingerprint,
} from "./tokens";

const REQUEST_ID = "3f0a5c8e-1d2b-4a6f-9c3e-7b5d1a2f4c60";

describe("token do link de assinatura", () => {
	it("é determinístico: o mesmo pedido sempre produz o mesmo link", () => {
		const a = buildSignatureToken({ requestId: REQUEST_ID, version: 0 });
		const b = buildSignatureToken({ requestId: REQUEST_ID, version: 0 });
		expect(a).toBe(b);
		expect(a).toMatch(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
	});

	it("reenviar (versão nova) invalida o link anterior", () => {
		const v0 = buildSignatureToken({ requestId: REQUEST_ID, version: 0 });
		const v1 = buildSignatureToken({ requestId: REQUEST_ID, version: 1 });
		expect(v0).not.toBe(v1);
		expect(
			isSignatureTokenValid(v0, { id: REQUEST_ID, tokenVersion: 1 }),
		).toBe(false);
		expect(
			isSignatureTokenValid(v1, { id: REQUEST_ID, tokenVersion: 1 }),
		).toBe(true);
	});

	it("recupera o id do pedido de dentro do token", () => {
		const token = buildSignatureToken({
			requestId: REQUEST_ID,
			version: 0,
		});
		expect(parseSignatureToken(token)?.requestId).toBe(REQUEST_ID);
	});

	it("recusa token de outro pedido mesmo com HMAC bem formado", () => {
		const other = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
		const token = buildSignatureToken({
			requestId: REQUEST_ID,
			version: 0,
		});
		expect(
			isSignatureTokenValid(token, { id: other, tokenVersion: 0 }),
		).toBe(false);
	});

	it("recusa token adulterado", () => {
		const token = buildSignatureToken({
			requestId: REQUEST_ID,
			version: 0,
		});
		const [id, tag] = token.split(".");
		const flipped = `${id}.${tag?.slice(0, -1)}${tag?.at(-1) === "A" ? "B" : "A"}`;
		expect(
			isSignatureTokenValid(flipped, { id: REQUEST_ID, tokenVersion: 0 }),
		).toBe(false);
	});

	it("recusa lixo", () => {
		expect(parseSignatureToken("")).toBeNull();
		expect(parseSignatureToken("sem-ponto")).toBeNull();
		expect(parseSignatureToken("nao-e-uuid.abc")).toBeNull();
		expect(
			isSignatureTokenValid("x.y", { id: REQUEST_ID, tokenVersion: 0 }),
		).toBe(false);
	});

	it("a impressão digital do token não revela o token", () => {
		const token = buildSignatureToken({
			requestId: REQUEST_ID,
			version: 0,
		});
		const fingerprint = tokenFingerprint(token);
		expect(fingerprint).toHaveLength(16);
		expect(token.includes(fingerprint)).toBe(false);
	});
});

describe("códigos curtos", () => {
	it("não usa caracteres ambíguos", () => {
		for (let index = 0; index < 40; index++) {
			const code = generateShortCode(8);
			expect(code).toHaveLength(8);
			expect(code).not.toMatch(/[O0I1L]/);
		}
	});
});

describe("impressão digital do aparelho", () => {
	it("muda com IP ou User-Agent", () => {
		const base = deviceFingerprint({ ip: "1.2.3.4", userAgent: "UA" });
		expect(deviceFingerprint({ ip: "1.2.3.4", userAgent: "UA" })).toBe(
			base,
		);
		expect(deviceFingerprint({ ip: "1.2.3.5", userAgent: "UA" })).not.toBe(
			base,
		);
		expect(deviceFingerprint({ ip: "1.2.3.4", userAgent: "UB" })).not.toBe(
			base,
		);
		expect(deviceFingerprint({})).not.toBe(base);
	});
});

describe("normalização e máscara", () => {
	it("e-mail em minúsculas e sem espaços", () => {
		expect(normalizeEmail("  Ana.Souza@UFAL.br ")).toBe(
			"ana.souza@ufal.br",
		);
	});

	it("esconde a parte local do e-mail", () => {
		expect(maskEmail("ana.souza@ufal.br")).toBe("an***@ufal.br");
	});

	it("CPF só dígitos, vazio vira null", () => {
		expect(normalizeCpf("123.456.789-01")).toBe("12345678901");
		expect(normalizeCpf("")).toBeNull();
		expect(normalizeCpf(null)).toBeNull();
	});

	it("máscara de CPF revela só o fim", () => {
		expect(maskCpf("12345678901")).toBe("***.***.789-01");
		expect(maskCpf("123")).toBeNull();
	});
});
