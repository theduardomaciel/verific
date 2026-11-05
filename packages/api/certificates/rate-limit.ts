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
