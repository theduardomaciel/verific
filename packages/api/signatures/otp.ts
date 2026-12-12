import { createHash } from "node:crypto";

import { env } from "@verific/env";

import { generateNumericCode, safeEqualHex } from "./tokens";

/**
 * Código de verificação de canal.
 *
 * É o controle em que todo o desenho se apoia: o link sozinho não assina nada.
 * Um e-mail reencaminhado chega a uma página que só libera o formulário depois
 * de um código enviado para a caixa do convidado — que o destinatário do
 * reencaminhamento não tem. Por isso o OTP não é opcional; sem ele a frase
 * "link intransferível" do e-mail seria mentira.
 *
 * Sobre o hash: é sha256 do código com o id do pedido como separador de
 * domínio, não uma KDF. Um código de 6 dígitos tem 10^6 possibilidades e
 * qualquer hash cabe numa tabela — inclusive com chave, que também estaria no
 * servidor. A proteção real contra força bruta é o teto de tentativas
 * (`OTP_MAX_ATTEMPTS`), o TTL curto e o rate limit; e quem tem leitura do banco
 * pode simplesmente marcar o pedido como assinado. Guardar em claro seria pior
 * sem ganhar nada.
 */

export const OTP_MAX_ATTEMPTS = 5;

export function otpTtlMs(): number {
	const minutes = env.SIGNATURE_OTP_TTL_MINUTES ?? 10;
	return minutes * 60 * 1000;
}

export function hashOtp(requestId: string, code: string): string {
	return createHash("sha256").update(`${requestId}:${code}`).digest("hex");
}

export interface IssuedOtp {
	/** Código em claro — só existe em memória e no e-mail. Nunca vai ao banco. */
	code: string;
	expiresAt: Date;
}

/** Sorteia o código, devolve em claro para o e-mail e o hash para gravar. */
export function issueOtp(requestId: string): {
	otp: IssuedOtp;
	otpHash: string;
	expiresAt: Date;
} {
	const code = generateNumericCode(6);
	const expiresAt = new Date(Date.now() + otpTtlMs());
	return {
		otp: { code, expiresAt },
		otpHash: hashOtp(requestId, code),
		expiresAt,
	};
}

export type OtpCheck =
	| { ok: true }
	| { ok: false; reason: "missing" | "expired" | "mismatch" | "too_many" };

/**
 * Confere o código sem tocar no banco: o chamador já carregou a linha (e a
 * travou). Separado da persistência para o teste poder exercitar a decisão
 * pura.
 */
export function checkOtp(input: {
	requestId: string;
	storedHash: string | null;
	expiresAt: Date | null;
	attempts: number;
	code: string;
	now?: Date;
}): OtpCheck {
	if (!input.storedHash || !input.expiresAt) {
		return { ok: false, reason: "missing" };
	}
	if (input.attempts >= OTP_MAX_ATTEMPTS) {
		return { ok: false, reason: "too_many" };
	}
	const now = input.now ?? new Date();
	if (input.expiresAt.getTime() <= now.getTime()) {
		return { ok: false, reason: "expired" };
	}
	if (!safeEqualHex(input.storedHash, hashOtp(input.requestId, input.code))) {
		return { ok: false, reason: "mismatch" };
	}
	return { ok: true };
}
