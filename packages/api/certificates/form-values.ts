import { db } from "@verific/drizzle";
import { and, eq, inArray, isNull } from "@verific/drizzle/orm";
import { formAnswer, formField, formVersion } from "@verific/drizzle/schema";

import { answerToValue } from "../lib/event-answers";

export type SnapshotFormFields = Record<
	string,
	{ label: string; value: string }
>;

function valueToString(value: unknown): string {
	if (value === null || value === undefined) return "";
	if (typeof value === "string") return value;
	if (typeof value === "number" || typeof value === "boolean") {
		return String(value);
	}
	if (typeof value === "bigint") return value.toString();
	if (Array.isArray(value)) {
		return value
			.map((item) => valueToString(item))
			.filter(Boolean)
			.join(", ");
	}
	if (typeof value === "object") {
		const record = value as Record<string, unknown>;
		if (typeof record["label"] === "string") return record["label"];
		if (typeof record["value"] === "string") return record["value"];
		try {
			return JSON.stringify(value);
		} catch {
			return "";
		}
	}
	// Symbol e função não têm texto útil para impressão no certificado.
	return "";
}

/**
 * Valores resolvidos do formulário do evento por participante.
 * Uma query para todos os participantes (evita N+1 na emissão em massa).
 */
export async function loadSnapshotFormFields(
	participantIds: string[],
): Promise<Map<string, SnapshotFormFields>> {
	const result = new Map<string, SnapshotFormFields>();
	if (participantIds.length === 0) return result;

	const rows = await db
		.select({
			participantId: formAnswer.participantId,
			key: formField.key,
			label: formField.label,
			valueText: formAnswer.valueText,
			valueNumber: formAnswer.valueNumber,
			valueDate: formAnswer.valueDate,
			valueJson: formAnswer.valueJson,
			updatedAt: formAnswer.updatedAt,
			version: formVersion.version,
		})
		.from(formAnswer)
		.innerJoin(formField, eq(formField.id, formAnswer.fieldId))
		.innerJoin(formVersion, eq(formVersion.id, formAnswer.formVersionId))
		.where(
			and(
				inArray(formAnswer.participantId, participantIds),
				isNull(formVersion.activityId),
			),
		)
		.orderBy(formAnswer.updatedAt);

	for (const row of rows) {
		const value = valueToString(answerToValue(row));
		if (!value) continue;
		let entry = result.get(row.participantId);
		if (!entry) {
			entry = {};
			result.set(row.participantId, entry);
		}
		// Última escrita vence (ordenado por updatedAt crescente).
		entry[row.key] = { label: row.label, value };
	}

	return result;
}
