import { createEnv } from "@t3-oss/env-nextjs";

import { z } from "@verific/zod";

export const env = createEnv({
	server: {
		NODE_ENV: z.enum(["development", "production", "test"]),
		VERCEL_URL: z.string(),
		DATABASE_URL: z.string().min(1),
		BETTER_AUTH_SECRET: z.string().min(32),
		BETTER_AUTH_URL: z.string().url(),
		GOOGLE_CLIENT_ID: z.string().min(1).optional(),
		GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
		S3_ENDPOINT: z.string().url().optional(),
		S3_REGION: z.string().min(1).optional(),
		S3_BUCKET: z.string().min(1).optional(),
		S3_ACCESS_KEY_ID: z.string().min(1).optional(),
		S3_SECRET_ACCESS_KEY: z.string().min(1).optional(),
		S3_PUBLIC_BASE_URL: z.string().url().optional(),
		S3_FORCE_PATH_STYLE: z.coerce.boolean().optional(),
		// Central email notification service. Everything stays optional here so
		// importing env never fails for an unselected provider; the
		// notifications module enforces per-provider requirements at runtime
		// (see @verific/api notifications/config).
		EMAIL_PROVIDER: z.enum(["console", "ses", "resend"]).optional(),
		EMAIL_FROM: z.string().min(1).optional(),
		EMAIL_DAILY_LIMIT: z.coerce.number().int().positive().optional(),
		SES_REGION: z.string().min(1).optional(),
		AWS_ACCESS_KEY_ID: z.string().min(1).optional(),
		AWS_SECRET_ACCESS_KEY: z.string().min(1).optional(),
		RESEND_API_KEY: z.string().min(1).optional(),
		// Scheduler for waitlist offer expiry (exact deadlines via QStash).
		QSTASH_TOKEN: z.string().min(1).optional(),
		QSTASH_CURRENT_SIGNING_KEY: z.string().min(1).optional(),
		QSTASH_NEXT_SIGNING_KEY: z.string().min(1).optional(),
		QSTASH_URL: z.string().url().optional(),
		CRON_SECRET: z.string().min(32).optional(),
		SCHEDULER_PROVIDER: z.enum(["console", "qstash"]).optional(),
		// IPs/faixas IPv4 (CIDR) separados por vírgula, com limites maiores
		RATE_LIMIT_RELAXED_CIDRS: z.string().optional(),
		// Bypass do gate de arquivamento APENAS em dev/teste. Em produção o
		// gate é sempre exigido, mesmo que a variável esteja "off".
		CERTIFICATES_ARCHIVE_GATE: z.enum(["on", "off"]).optional(),
		// Selo digital dos certificados (PAdES). O .p12 em base64 e a senha.
		// Sem eles, produção falha alto ao selar; em dev um script gera uma
		// identidade própria. `kind` entra na página de verificação: um selo
		// autoemitido nunca pode se apresentar como ICP-Brasil.
		SIGNING_IDENTITY_P12: z.string().min(1).optional(),
		SIGNING_IDENTITY_PASSPHRASE: z.string().optional(),
		SIGNING_IDENTITY_KIND: z.enum(["icp_brasil", "self_issued"]).optional(),
		// ACT que carimba o selo (RFC 3161). Sem ela o selo sai em B-B, sem
		// hora provada; indisponibilidade do ACT nunca impede a emissão.
		TIMESTAMP_AUTHORITY_URL: z.string().url().optional(),
		// Segredo do HMAC que deriva os links de assinatura. Opcional: sem ele
		// uma subchave é derivada de BETTER_AUTH_SECRET (ver
		// packages/api/signatures/tokens.ts). Girar isto invalida links vivos.
		SIGNATURE_TOKEN_SECRET: z.string().min(32).optional(),
		// Link de assinatura: validade do convite e do código por e-mail.
		SIGNATURE_REQUEST_TTL_DAYS: z.coerce
			.number()
			.int()
			.positive()
			.optional(),
		SIGNATURE_OTP_TTL_MINUTES: z.coerce
			.number()
			.int()
			.positive()
			.optional(),
		// Upstash Redis para rate limit da verificação pública. Opcional:
		// sem as duas variáveis o limitador é desativado (fail-open).
		UPSTASH_REDIS_REST_URL: z.string().url().optional(),
		UPSTASH_REDIS_REST_TOKEN: z.string().min(1).optional(),
	},
	client: {
		NEXT_PUBLIC_APP_URL: z.url(),
		NEXT_PUBLIC_VERCEL_URL: z.string(),
		NEXT_PUBLIC_STORAGE_BASE_URL: z.string().url().optional(),
	},
	runtimeEnv: {
		NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
		NEXT_PUBLIC_VERCEL_URL: process.env.NEXT_PUBLIC_VERCEL_URL,
		NEXT_PUBLIC_STORAGE_BASE_URL: process.env.NEXT_PUBLIC_STORAGE_BASE_URL,
		NODE_ENV: process.env.NODE_ENV,
		VERCEL_URL: process.env.VERCEL_URL,
		DATABASE_URL: process.env.DATABASE_URL,
		BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
		BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
		GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
		GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
		S3_ENDPOINT: process.env.S3_ENDPOINT,
		S3_REGION: process.env.S3_REGION,
		S3_BUCKET: process.env.S3_BUCKET,
		S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
		S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
		S3_PUBLIC_BASE_URL: process.env.S3_PUBLIC_BASE_URL,
		S3_FORCE_PATH_STYLE: process.env.S3_FORCE_PATH_STYLE,
		EMAIL_PROVIDER: process.env.EMAIL_PROVIDER,
		EMAIL_FROM: process.env.EMAIL_FROM,
		EMAIL_DAILY_LIMIT: process.env.EMAIL_DAILY_LIMIT,
		SES_REGION: process.env.SES_REGION,
		AWS_ACCESS_KEY_ID: process.env.AWS_ACCESS_KEY_ID,
		AWS_SECRET_ACCESS_KEY: process.env.AWS_SECRET_ACCESS_KEY,
		RESEND_API_KEY: process.env.RESEND_API_KEY,
		QSTASH_TOKEN: process.env.QSTASH_TOKEN,
		QSTASH_CURRENT_SIGNING_KEY: process.env.QSTASH_CURRENT_SIGNING_KEY,
		QSTASH_NEXT_SIGNING_KEY: process.env.QSTASH_NEXT_SIGNING_KEY,
		QSTASH_URL: process.env.QSTASH_URL,
		CRON_SECRET: process.env.CRON_SECRET,
		SCHEDULER_PROVIDER: process.env.SCHEDULER_PROVIDER,
		RATE_LIMIT_RELAXED_CIDRS: process.env.RATE_LIMIT_RELAXED_CIDRS,
		CERTIFICATES_ARCHIVE_GATE: process.env.CERTIFICATES_ARCHIVE_GATE,
		SIGNING_IDENTITY_P12: process.env.SIGNING_IDENTITY_P12,
		SIGNING_IDENTITY_PASSPHRASE: process.env.SIGNING_IDENTITY_PASSPHRASE,
		SIGNING_IDENTITY_KIND: process.env.SIGNING_IDENTITY_KIND,
		TIMESTAMP_AUTHORITY_URL: process.env.TIMESTAMP_AUTHORITY_URL,
		SIGNATURE_TOKEN_SECRET: process.env.SIGNATURE_TOKEN_SECRET,
		SIGNATURE_REQUEST_TTL_DAYS: process.env.SIGNATURE_REQUEST_TTL_DAYS,
		SIGNATURE_OTP_TTL_MINUTES: process.env.SIGNATURE_OTP_TTL_MINUTES,
		UPSTASH_REDIS_REST_URL: process.env.UPSTASH_REDIS_REST_URL,
		UPSTASH_REDIS_REST_TOKEN: process.env.UPSTASH_REDIS_REST_TOKEN,
	},
	emptyStringAsUndefined: true,
});

export const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
