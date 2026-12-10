import "server-only";
import { Client } from "@upstash/qstash";

import { env } from "@verific/env";

import { emailUrl } from "../notifications/urls";

import type {
	CertificateJobScheduler,
	NotificationRetryScheduler,
	OfferExpiryScheduler,
	ScheduleOfferExpiryArgs,
	ScheduleOfferExpiryResult,
} from "./index";

const MAX_DELAY_DAYS = 6; // Free plan limit is 7 days; leave 1 day margin
const MAX_DELAY_MS = MAX_DELAY_DAYS * 24 * 60 * 60 * 1000;

/**
 * Production scheduler using Upstash QStash.
 * Publishes to the offer-expiry endpoint with absolute delivery time.
 */
export function createQStashScheduler(): OfferExpiryScheduler {
	const token = env.QSTASH_TOKEN;
	if (!token) {
		throw new Error(
			"QSTASH_TOKEN is not set. Set it or use SCHEDULER_PROVIDER=console.",
		);
	}

	const client = new Client({ token });

	return {
		async schedule(
			args: ScheduleOfferExpiryArgs,
		): Promise<ScheduleOfferExpiryResult> {
			const now = Date.now();
			const expiresAtMs = new Date(args.expiresAt).getTime();
			let delayMs = expiresAtMs - now;

			// Clamp to free-plan max delay (~6 days)
			if (delayMs > MAX_DELAY_MS) {
				delayMs = MAX_DELAY_MS;
			}
			if (delayMs < 0) delayMs = 0;

			const notBefore = Math.ceil((now + delayMs) / 1000); // Unix seconds, UTC
			// A reschedule (after the clamp above) gets its own id
			const dedupId = `offer-expiry:${args.enrollmentId}:${args.offeredAt}:${notBefore}`;
			const url = emailUrl("/api/jobs/offer-expiry");

			// Errors propagate: the caller logs them without breaking offer creation
			const res = await client.publishJSON({
				url,
				body: {
					enrollmentId: args.enrollmentId,
					activityId: args.activityId,
					offeredAt: args.offeredAt,
					expiresAt: args.expiresAt,
				},
				notBefore,
				retries: 3,
				deduplicationId: dedupId,
			});
			// @upstash/qstash v2 returns { messageId } on success
			const messageId = (res as { messageId?: string }).messageId;
			return { messageId };
		},
	};
}

/**
 * Reenvio de notificações: publica no endpoint de retry com horário
 * absoluto. Uma entrega por notificação e rodada (deduplicação).
 */
export function createQStashNotificationRetryScheduler(): NotificationRetryScheduler {
	const token = env.QSTASH_TOKEN;
	if (!token) {
		throw new Error(
			"QSTASH_TOKEN is not set. Set it or use SCHEDULER_PROVIDER=console.",
		);
	}
	const client = new Client({ token });

	return {
		async scheduleRetry({ notificationId, round, notBefore }) {
			const res = await client.publishJSON({
				url: emailUrl("/api/jobs/notification-retry"),
				body: { notificationId, round },
				notBefore: Math.ceil(notBefore.getTime() / 1000),
				retries: 3,
				deduplicationId: `notification-retry:${notificationId}:${round}`,
			});
			return { messageId: (res as { messageId?: string }).messageId };
		},
	};
}

export function createQStashCertificateScheduler(): CertificateJobScheduler {
	const token = env.QSTASH_TOKEN;
	if (!token) {
		throw new Error(
			"QSTASH_TOKEN is not set. Set it or use SCHEDULER_PROVIDER=console.",
		);
	}
	const client = new Client({ token });

	return {
		async scheduleCertificateRender({ exportId, certificateId }) {
			const res = await client.publishJSON({
				url: emailUrl("/api/jobs/certificate-render"),
				body: { exportId, certificateId },
				retries: 3,
				deduplicationId: `certificate-render:${exportId}:${certificateId}`,
			});
			return { messageId: (res as { messageId?: string }).messageId };
		},
		async scheduleCertificateBundle({ exportId }) {
			const res = await client.publishJSON({
				url: emailUrl("/api/jobs/certificate-export"),
				body: { exportId },
				retries: 3,
				deduplicationId: `certificate-export:${exportId}`,
			});
			return { messageId: (res as { messageId?: string }).messageId };
		},
	};
}
