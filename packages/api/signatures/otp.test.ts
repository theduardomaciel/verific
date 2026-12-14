import { describe, expect, it } from "vitest";

import {
	AUTH_WINDOW_MS,
	checkSignatureOtp,
	generateOtpCode,
	hashOtpCode,
	issueOtp,
	nextOtpExpiry,
	OTP_MAX_ATTEMPTS,
} from "./otp";

const REQUEST_ID = "3f0a5c8e-1d2b-4a6f-9c3e-7b5d1a2f4c60";
const OTHER_ID = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const EXPIRES = new Date("2026-04-12T13:10:00.000Z");
const NOW = new Date("2026-04-12T13:00:00.000Z");

describe("código de assinatura", () => {
	it("tem seis dígitos, inclusive começando com zero", () => {
		for (let index = 0; index < 200; index++) {
			expect(generateOtpCode()).toMatch(/^\d{6}$/);
		}
	});

	it("é sorteado: dois códigos seguidos não são iguais", () => {
		const codes = new Set<string>();
		for (let index = 0; index < 50; index++) codes.add(generateOtpCode());
		// 50 sorteios de 10^6 colidindo seria sinal de gerador quebrado.
		expect(codes.size).toBeGreaterThan(40);
	});

	it("o hash depende do pedido: o mesmo código em outro convite é outro hash", () => {
		const code = "123456";
		expect(hashOtpCode(REQUEST_ID, code)).not.toBe(
			hashOtpCode(OTHER_ID, code),
		);
	});

	it("o hash não é reversível pelo formato", () => {
		const code = "123456";
		const hash = hashOtpCode(REQUEST_ID, code);
		expect(hash).toMatch(/^[0-9a-f]{64}$/);
		expect(hash).not.toContain(code);
	});
});

describe("emissão do código", () => {
	it("devolve código, hash e expiração coerentes", () => {
		const issued = issueOtp(REQUEST_ID, NOW);
		expect(issued.code).toMatch(/^\d{6}$/);
		expect(issued.hash).toBe(hashOtpCode(REQUEST_ID, issued.code));
		expect(issued.expiresAt.getTime()).toBeGreaterThan(NOW.getTime());
	});

	it("cada emissão sorteia outro código", () => {
		const first = issueOtp(REQUEST_ID, NOW);
		const second = issueOtp(REQUEST_ID, NOW);
		expect(first.code).not.toBe(second.code);
		expect(first.hash).not.toBe(second.hash);
	});

	it("a expiração de um código novo fica no futuro", () => {
		expect(nextOtpExpiry(NOW).getTime()).toBeGreaterThan(NOW.getTime());
	});
});

describe("conferência do código", () => {
	const issued = issueOtp(REQUEST_ID, NOW);

	function check(
		overrides: Partial<Parameters<typeof checkSignatureOtp>[0]> = {},
	) {
		return checkSignatureOtp({
			requestId: REQUEST_ID,
			storedHash: issued.hash,
			expiresAt: issued.expiresAt,
			attempts: 0,
			code: issued.code,
			now: NOW,
			...overrides,
		});
	}

	it("aceita o código correto dentro do prazo", () => {
		expect(check()).toEqual({ ok: true });
	});

	it("recusa código errado", () => {
		const wrong = issued.code === "000000" ? "111111" : "000000";
		expect(check({ code: wrong })).toEqual({
			ok: false,
			reason: "mismatch",
		});
	});

	it("recusa depois de expirado, mesmo com o código certo", () => {
		expect(check({ now: new Date(EXPIRES.getTime() + 1) })).toEqual({
			ok: false,
			reason: "expired",
		});
	});

	it("recusa sem código pendente", () => {
		expect(check({ storedHash: null })).toEqual({
			ok: false,
			reason: "missing",
		});
		expect(check({ expiresAt: null })).toEqual({
			ok: false,
			reason: "missing",
		});
	});

	it("recusa quando o teto de tentativas foi atingido", () => {
		expect(check({ attempts: OTP_MAX_ATTEMPTS })).toEqual({
			ok: false,
			reason: "too_many",
		});
	});

	it("recusa o hash de outro pedido, mesmo com o código que o gerou", () => {
		const foreign = issueOtp(OTHER_ID, NOW);
		expect(check({ storedHash: foreign.hash, code: foreign.code })).toEqual(
			{
				ok: false,
				reason: "mismatch",
			},
		);
	});

	it("recusa hash malformado sem lançar", () => {
		// `Buffer.from("xyz", "hex")` vira buffer vazio: comprimento diferente
		// do esperado, então a resposta é "não bate", não uma exceção.
		expect(check({ storedHash: "xyz" })).toEqual({
			ok: false,
			reason: "mismatch",
		});
	});

	it("a janela de autenticação é de 30 minutos", () => {
		expect(AUTH_WINDOW_MS).toBe(30 * 60 * 1000);
	});
});
