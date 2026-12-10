import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

import { env } from "@verific/env";

let limiter: Ratelimit | null = null;

function getLimiter(): Ratelimit | null {
	if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
		return null;
	}
	if (!limiter) {
		limiter = new Ratelimit({
			redis: new Redis({
				url: env.UPSTASH_REDIS_REST_URL,
				token: env.UPSTASH_REDIS_REST_TOKEN,
			}),
			limiter: Ratelimit.slidingWindow(30, "1 m"),
			prefix: "verification",
			analytics: false,
		});
	}
	return limiter;
}

/**
 * Rate limit básico da verificação pública. Fail-open: uma indisponibilidade
 * do Redis não pode derrubar a validação de um certificado legítimo.
 */
export async function checkVerificationRateLimit(identifier: string): Promise<{
	success: boolean;
	reset?: number;
}> {
	const instance = getLimiter();
	if (!instance) return { success: true };
	try {
		const result = await instance.limit(identifier);
		return { success: result.success, reset: result.reset };
	} catch (error) {
		console.error("[certificates] rate limit indisponível:", error);
		return { success: true };
	}
}

let issueLimiter: Ratelimit | null = null;

function getIssueLimiter(): Ratelimit | null {
	if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
		return null;
	}
	if (!issueLimiter) {
		issueLimiter = new Ratelimit({
			redis: new Redis({
				url: env.UPSTASH_REDIS_REST_URL,
				token: env.UPSTASH_REDIS_REST_TOKEN,
			}),
			// Emitir é caro (renderiza PDF, grava snapshot) e a pessoa só
			// precisa de uma unidade por vez.
			limiter: Ratelimit.slidingWindow(20, "1 h"),
			prefix: "certificate-issue",
			analytics: false,
		});
	}
	return issueLimiter;
}

/**
 * Limite da emissão sob demanda, por titular. Fail-open pelo mesmo motivo da
 * verificação: indisponibilidade do Redis não pode impedir alguém de emitir o
 * próprio certificado.
 */
export async function checkSelfIssueRateLimit(userId: string): Promise<{
	success: boolean;
	reset?: number;
}> {
	const instance = getIssueLimiter();
	if (!instance) return { success: true };
	try {
		const result = await instance.limit(userId);
		return { success: result.success, reset: result.reset };
	} catch (error) {
		console.error(
			"[certificates] rate limit de emissão indisponível:",
			error,
		);
		return { success: true };
	}
}
