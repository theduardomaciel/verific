import { db } from "@verific/drizzle";
import { and, eq, inArray, isNotNull, sql } from "@verific/drizzle/orm";
import { notification } from "@verific/drizzle/schema";

/**
 * Estado do aviso "certificados disponíveis" por pessoa e lote de emissão.
 *
 * O e-mail é um por pessoa por lote: a chave de idempotência é
 * `certificate_available:{evento}:{pessoa}:{lote}` e ganha um sufixo quando o
 * aviso é reenviado à mão. Por isso a leitura parte dos `entityRefs` da fila —
 * o que interessa é "esta pessoa foi avisada deste lote", não quantas vezes.
 *
 * Um aviso existente pode estar em qualquer estado da fila: `sent` é o caso
 * normal, `pending`/`sending` estão a caminho, `failed`/`blocked_quota`/`skipped`
 * precisam de decisão humana (o reenvio manual usa uma chave nova).
 */

export interface CertificateNotificationTarget {
	userId: string;
	issuanceBatchId: string;
}

export interface CertificateNotificationState {
	status: string;
	sentAt: Date | null;
}

/** Identificador estável de um alvo, para mapas e para a UI. */
export function certificateTargetId(
	target: CertificateNotificationTarget,
): string {
	return `${target.userId}:${target.issuanceBatchId}`;
}

/** Alvos de um conjunto de certificados, sem repetir pessoa + lote. */
export function certificateNotificationTargets(
	rows: Array<{ userId: string; issuanceBatchId: string }>,
): CertificateNotificationTarget[] {
	const seen = new Map<string, CertificateNotificationTarget>();
	for (const row of rows) {
		const target = {
			userId: row.userId,
			issuanceBatchId: row.issuanceBatchId,
		};
		seen.set(certificateTargetId(target), target);
	}
	return [...seen.values()];
}

/**
 * Quem já tem aviso registrado, por alvo.
 *
 * Consulta por lote (`entityRefs->>'issuanceBatchId'`) em vez de uma condição
 * por pessoa: um evento grande tem muitos alvos e poucos lotes.
 */
export async function loadCertificateNotificationState(
	projectId: string,
	targets: CertificateNotificationTarget[],
): Promise<Map<string, CertificateNotificationState>> {
	const state = new Map<string, CertificateNotificationState>();
	if (targets.length === 0) return state;
	const wanted = new Set(targets.map(certificateTargetId));
	const batchIds = [
		...new Set(targets.map((target) => target.issuanceBatchId)),
	];

	const rows = await db
		.select({
			userId: sql<string>`${notification.entityRefs}->>'userId'`,
			issuanceBatchId: sql<string>`${notification.entityRefs}->>'issuanceBatchId'`,
			status: notification.status,
			sentAt: notification.sentAt,
		})
		.from(notification)
		.where(
			and(
				eq(notification.type, "certificate_available"),
				eq(notification.eventId, projectId),
				isNotNull(notification.entityRefs),
				inArray(
					sql`${notification.entityRefs}->>'issuanceBatchId'`,
					batchIds,
				),
			),
		);

	for (const row of rows) {
		const id = `${row.userId}:${row.issuanceBatchId}`;
		if (!wanted.has(id)) continue;
		// Reenvio cria outra linha para o mesmo alvo: vale a mais recente.
		const current = state.get(id);
		if (
			!current ||
			(row.sentAt && (!current.sentAt || row.sentAt > current.sentAt))
		) {
			state.set(id, { status: row.status, sentAt: row.sentAt });
		}
	}
	return state;
}
