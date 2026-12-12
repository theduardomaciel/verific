import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { env } from "@verific/env";

/**
 * Rate limit do fluxo público de assinatura.
 *
 * É superfície não autenticada, então cada etapa tem o seu balde: abrir o link
 * é barato e frequente, pedir código é o passo que custa um e-mail, e assinar é
 * o que não pode ser tentado em série. Todos são fail-open, pelo mesmo motivo
 * da verificação pública: indisponibilidade do Redis não pode impedir alguém
 * de assinar um documento legítimo.
 */

type Window = `${number} ${"s" | "m" | "h" | "d"}`;

const limiters = new Map<string, Ratelimit | null>();

function getLimiter(prefix: string, tokens: number, window: Window) {
	const cached = limiters.get(prefix);
	if (cached !== undefined) return cached;
	if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
		limiters.set(prefix, null);
		return null;
	}
	const limiter = new Ratelimit({
		redis: new Redis({
			url: env.UPSTASH_REDIS_REST_URL,
			token: env.UPSTASH_REDIS_REST_TOKEN,
		}),
		limiter: Ratelimit.slidingWindow(tokens, window),
		prefix,
		analytics: false,
	});
	limiters.set(prefix, limiter);
	return limiter;
}

export interface LimitResult {
	success: boolean;
	reset?: number;
}

async function limit(
	prefix: string,
	tokens: number,
	window: Window,
	identifier: string,
): Promise<LimitResult> {
	const instance = getLimiter(prefix, tokens, window);
	if (!instance) return { success: true };
	try {
		const result = await instance.limit(identifier);
		return { success: result.success, reset: result.reset };
	} catch (error) {
		console.error(`[signatures] rate limit ${prefix} indisponível:`, error);
		return { success: true };
	}
}

/** Abrir o link: generoso, é leitura. */
export function limitSignatureView(ip: string): Promise<LimitResult> {
	return limit("signature-view", 60, "1 m", ip);
}

/**
 * Pedir código: o passo que gasta e-mail. Dois baldes — por pedido, para não
 * inundar a caixa do signatário, e por IP, para não varrer pedidos alheios.
 */
export async function limitSignatureOtp(
	requestId: string,
	ip: string,
): Promise<LimitResult> {
	const byRequest = await limit(
		"signature-otp-request",
		5,
		"10 m",
		requestId,
	);
	if (!byRequest.success) return byRequest;
	return limit("signature-otp-ip", 10, "10 m", ip);
}

/** Conferir código: freia a força bruta antes do teto de tentativas. */
export function limitSignatureAttempt(requestId: string): Promise<LimitResult> {
	return limit("signature-attempt", 10, "15 m", requestId);
}

/** Criar passagem para o celular. */
export function limitSignatureHandoff(requestId: string): Promise<LimitResult> {
	return limit("signature-handoff", 10, "5 m", requestId);
}

/** Gravar a assinatura. */
export function limitSignatureSubmit(requestId: string): Promise<LimitResult> {
	return limit("signature-submit", 5, "1 h", requestId);
}

/**
 * Criar convites pelo painel: o organizador importa uma lista, então o balde é
 * por evento e não por pessoa.
 */
export function limitSignatureInvite(projectId: string): Promise<LimitResult> {
	return limit("signature-invite", 120, "1 h", projectId);
}
