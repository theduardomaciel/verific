import { createHmac } from "node:crypto";

import { env } from "@verific/env";

import { signatureTokenSecret, safeEqualHex } from "./tokens";

/**
 * Código de verificação de canal.
 *
 * É o controle em que todo o desenho se apoia: o link sozinho não assina nada.
 * Um e-mail reencaminhado chega a uma página que só libera o formulário depois
 * de um código enviado para a caixa do convidado — que o destinatário do
 * reencaminhamento não tem. Por isso o OTP não é opcional; sem ele a frase
 * "link intransferível" do e-mail seria mentira.
 *
 * **Derivado, não sorteado.** `código = Decimal(HMAC(segredo, requestId:expiraEm))
 * truncado em 6 dígitos`. Pelo mesmo motivo do token: o serviço de notificações
 * remonta as props a cada tentativa de envio, então um código aleatório não
 * guardado não poderia ser reenviado. Aqui não há código em repouso, e pedir de
 * novo sorteia outro `expiraEm` — logo, outro código.
 *
 * A força não vem do hash, vem do processo: 10^6 possibilidades só valem contra
 * quem pode tentar, e quem pode tentar bate no teto de `OTP_MAX_ATTEMPTS`, no
 * TTL curto e no rate limit.
 */

export const OTP_MAX_ATTEMPTS = 5;

/** Janela para assinar depois de conferir o código. */
export const AUTH_WINDOW_MS = 30 * 60 * 1000;

export function otpTtlMs(): number {
	const minutes = env.SIGNATURE_OTP_TTL_MINUTES ?? 10;
	return minutes * 60 * 1000;
}

/**
 * Seis dígitos derivados do pedido e do instante de expiração. O `expiraEm`
 * entra na conta exatamente como foi gravado, então a reconstrução posterior
 * (no reenvio do e-mail) dá o mesmo código.
 */
export function signatureOtp(input: {
	requestId: string;
	expiresAt: Date;
}): string {
	const digest = createHmac("sha256", signatureTokenSecret())
		.update(`otp:${input.requestId}:${input.expiresAt.getTime()}`)
		.digest();
	// 32 bits bastam: `% 1e6` sobre um inteiro sem sinal.
	const value = digest.readUInt32BE(0) % 1_000_000;
	return String(value).padStart(6, "0");
}

/** Expiração de um código novo, a partir de agora. */
export function nextOtpExpiry(now: Date = new Date()): Date {
	return new Date(now.getTime() + otpTtlMs());
}

export type OtpCheck =
	| { ok: true }
	| { ok: false; reason: "missing" | "expired" | "mismatch" | "too_many" };

/**
 * Confere o código sem tocar no banco: o chamador já carregou a linha (e a
 * travou). Separado da persistência para o teste poder exercitar a decisão pura.
 */
export function checkSignatureOtp(input: {
	requestId: string;
	expiresAt: Date | null;
	attempts: number;
	code: string;
	now?: Date;
}): OtpCheck {
	if (!input.expiresAt) return { ok: false, reason: "missing" };
	if (input.attempts >= OTP_MAX_ATTEMPTS) {
		return { ok: false, reason: "too_many" };
	}
	const now = input.now ?? new Date();
	if (input.expiresAt.getTime() <= now.getTime()) {
		return { ok: false, reason: "expired" };
	}
	const expected = Buffer.from(
		signatureOtp({
			requestId: input.requestId,
			expiresAt: input.expiresAt,
		}),
	);
	const actual = Buffer.from(input.code.padStart(6, "0").slice(0, 6));
	if (expected.length !== actual.length) {
		return { ok: false, reason: "mismatch" };
	}
	// Comparação em tempo constante também aqui: o código é curto, mas não há
	// razão para vazar quantos dígitos bateram.
	if (!safeEqualHex(expected.toString("hex"), actual.toString("hex"))) {
		return { ok: false, reason: "mismatch" };
	}
	return { ok: true };
}
