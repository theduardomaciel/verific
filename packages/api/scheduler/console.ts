import "server-only";
import type {
	CertificateJobScheduler,
	NotificationRetryScheduler,
	OfferExpiryScheduler,
	ScheduleOfferExpiryArgs,
	ScheduleOfferExpiryResult,
} from "./index";

/**
 * Development/test scheduler. Logs what would be published and does nothing.
 * Never fails.
 */
export function createConsoleScheduler(): OfferExpiryScheduler {
	return {
		async schedule(
			args: ScheduleOfferExpiryArgs,
		): Promise<ScheduleOfferExpiryResult> {
			console.log(
				`[scheduler:console] Would schedule offer expiry: enrollmentId=${args.enrollmentId}, activityId=${args.activityId}, offeredAt=${args.offeredAt}, expiresAt=${args.expiresAt}`,
			);
			return { messageId: `console-${Date.now()}-${args.enrollmentId}` };
		},
	};
}

export function createConsoleNotificationRetryScheduler(): NotificationRetryScheduler {
	return {
		async scheduleRetry({ notificationId, round, notBefore }) {
			console.log(
				`[scheduler:console] Would schedule notification retry: notificationId=${notificationId}, round=${round}, notBefore=${notBefore.toISOString()}`,
			);
			return { messageId: `console-${Date.now()}-${notificationId}` };
		},
	};
}

export function createConsoleCertificateScheduler(): CertificateJobScheduler {
	return {
		async scheduleCertificateRender({ exportId, certificateId }) {
			console.log(
				`[scheduler:console] Would render certificate ${certificateId} for export ${exportId}`,
			);
			return {
				messageId: `console-${Date.now()}-${exportId}-${certificateId}`,
			};
		},
		async scheduleCertificateBundle({ exportId }) {
			console.log(
				`[scheduler:console] Would bundle certificate export ${exportId}`,
			);
			return { messageId: `console-${Date.now()}-bundle-${exportId}` };
		},
	};
}
