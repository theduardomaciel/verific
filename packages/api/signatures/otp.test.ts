import { describe, expect, it } from "vitest";

import {
	AUTH_WINDOW_MS,
	checkSignatureOtp,
	nextOtpExpiry,
	OTP_MAX_ATTEMPTS,
	signatureOtp,
} from "./otp";

const REQUEST_ID = "3f0a5c8e-1d2b-4a6f-9c3e-7b5d1a2f4c60";
const EXPIRES = new Date("2026-04-12T13:10:00.000Z");
const NOW = new Date("2026-04-12T13:00:00.000Z");

describe("código de assinatura", () => {
	it("é derivado: o mesmo pedido e a mesma expiração dão o mesmo código", () => {
		const a = signatureOtp({ requestId: REQUEST_ID, expiresAt: EXPIRES });
		const b = signatureOtp({ requestId: REQUEST_ID, expiresAt: EXPIRES });
		expect(a).toBe(b);
		expect(a).toMatch(/^\d{6}$/);
	});

	it("muda quando a expiração muda, que é o que um novo pedido faz", () => {
		const a = signatureOtp({ requestId: REQUEST_ID, expiresAt: EXPIRES });
		const b = signatureOtp({
			requestId: REQUEST_ID,
			expiresAt: new Date(EXPIRES.getTime() + 60_000),
		});
		expect(a).not.toBe(b);
	});

	it("muda entre pedidos diferentes", () => {
		const a = signatureOtp({ requestId: REQUEST_ID, expiresAt: EXPIRES });
		const b = signatureOtp({
			requestId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
			expiresAt: EXPIRES,
		});
		expect(a).not.toBe(b);
	});

	it("tem sempre seis dígitos, inclusive começando com zero", () => {
		for (let minute = 0; minute < 60; minute++) {
			const code = signatureOtp({
				requestId: REQUEST_ID,
				expiresAt: new Date(EXPIRES.getTime() + minute * 60_000),
			});
			expect(code).toMatch(/^\d{6}$/);
		}
	});
});

describe("conferência do código", () => {
	const valid = signatureOtp({ requestId: REQUEST_ID, expiresAt: EXPIRES });

	it("aceita o código correto dentro do prazo", () => {
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: EXPIRES,
				attempts: 0,
				code: valid,
				now: NOW,
			}),
		).toEqual({ ok: true });
	});

	it("recusa código errado", () => {
		const wrong = valid === "000000" ? "111111" : "000000";
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: EXPIRES,
				attempts: 0,
				code: wrong,
				now: NOW,
			}),
		).toEqual({ ok: false, reason: "mismatch" });
	});

	it("recusa depois de expirado", () => {
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: EXPIRES,
				attempts: 0,
				code: valid,
				now: new Date(EXPIRES.getTime() + 1),
			}),
		).toEqual({ ok: false, reason: "expired" });
	});

	it("recusa sem código pedido", () => {
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: null,
				attempts: 0,
				code: valid,
				now: NOW,
			}),
		).toEqual({ ok: false, reason: "missing" });
	});

	it("recusa quando o teto de tentativas foi atingido, mesmo com o código certo", () => {
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: EXPIRES,
				attempts: OTP_MAX_ATTEMPTS,
				code: valid,
				now: NOW,
			}),
		).toEqual({ ok: false, reason: "too_many" });
	});

	it("recusa código de outro pedido", () => {
		const foreign = signatureOtp({
			requestId: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee",
			expiresAt: EXPIRES,
		});
		// Pode coincidir por acaso (1 em 10^6); só falha se for diferente.
		if (foreign === valid) return;
		expect(
			checkSignatureOtp({
				requestId: REQUEST_ID,
				expiresAt: EXPIRES,
				attempts: 0,
				code: foreign,
				now: NOW,
			}),
		).toEqual({ ok: false, reason: "mismatch" });
	});

	it("a janela de autenticação é de 30 minutos", () => {
		expect(AUTH_WINDOW_MS).toBe(30 * 60 * 1000);
	});

	it("a expiração de um código novo fica no futuro", () => {
		expect(nextOtpExpiry(NOW).getTime()).toBeGreaterThan(NOW.getTime());
	});
});
