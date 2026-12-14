import { createHmac, randomInt, timingSafeEqual } from "node:crypto";

import { env } from "@verific/env";

import { signatureTokenSecret } from "./tokens";

/**
 * Código de verificação de canal.
 *
 * É o controle em que todo o desenho se apoia: o link sozinho não assina nada.
 * Um e-mail reencaminhado chega a uma página que só libera o formulário depois
 * de um código enviado para a caixa do convidado — que o destinatário do
 * reencaminhamento não tem. Por isso o OTP não é opcional; sem ele a frase
 * "link intransferível" do e-mail seria mentira.
 *
 * **Sorteado, não derivado.** A primeira versão derivava o código de
 * `(requestId, otpExpiresAt)` por HMAC, porque o serviço de notificações
 * remonta as props a cada tentativa e um segredo aleatório não guardado não
 * poderia ser reenviado. O raciocínio estava certo para o *token do link*, que
 * precisa ser reconstruível para sempre, e errado para o código: um código de
 * uso único que pode ser recalculado dias depois não é de uso único. Hoje o
 * código é sorteado, guardado só como hash e entregue por `sendNotificationNow`
 * — um caminho de envio que carrega o conteúdo em vez de reconstruí-lo.
 *
 * Sobre o hash ser com chave (HMAC e não sha256 puro): 10^6 possibilidades
 * cabem numa tabela em menos de um segundo, então um dump do banco com sha256
 * puro entregaria o código enquanto ele vale. Com HMAC, um ataque offline
 * precisaria também do segredo do servidor — que é o mesmo que já seria
 * necessário para forjar um link. Depois do TTL, o hash não vale nada: é o
 * ciclo de vida que um código de verificação deve ter.
 */

export const OTP_MAX_ATTEMPTS = 5;

/** Janela para assinar depois de conferir o código. */
export const AUTH_WINDOW_MS = 30 * 60 * 1000;

export function otpTtlMs(): number {
	const minutes = env.SIGNATURE_OTP_TTL_MINUTES ?? 10;
	return minutes * 60 * 1000;
}

/** Seis dígitos de CSPRNG, com zeros à esquerda. */
export function generateOtpCode(): string {
	let code = "";
	for (let index = 0; index < 6; index++) {
		code += String(randomInt(0, 10));
	}
	return code;
}

/**
 * Hash do código, com o pedido como separador de domínio: o mesmo número em
 * pedidos diferentes produz hashes diferentes, então um hash vazado não serve
 * para outro convite.
 */
export function hashOtpCode(requestId: string, code: string): string {
	return createHmac("sha256", signatureTokenSecret())
		.update(`otp-code:${requestId}:${code}`)
		.digest("hex");
}

/** Expiração de um código novo, a partir de agora. */
export function nextOtpExpiry(now: Date = new Date()): Date {
	return new Date(now.getTime() + otpTtlMs());
}

export interface IssuedOtp {
	/** Código em claro. Existe em memória e no e-mail, nunca no banco. */
	code: string;
	hash: string;
	expiresAt: Date;
}

/** Sorteia o código e devolve o que gravar e o que enviar. */
export function issueOtp(requestId: string, now: Date = new Date()): IssuedOtp {
	const code = generateOtpCode();
	return {
		code,
		hash: hashOtpCode(requestId, code),
		expiresAt: nextOtpExpiry(now),
	};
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
	const expected = Buffer.from(input.storedHash, "hex");
	const actual = Buffer.from(
		hashOtpCode(input.requestId, input.code.padStart(6, "0").slice(0, 6)),
		"hex",
	);
	if (expected.length !== actual.length) {
		return { ok: false, reason: "mismatch" };
	}
	if (!timingSafeEqual(expected, actual)) {
		return { ok: false, reason: "mismatch" };
	}
	return { ok: true };
}
