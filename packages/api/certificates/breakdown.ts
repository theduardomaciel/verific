import type { CertificateSnapshot } from "@verific/drizzle/certificate-template";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

/**
 * Breakdown legível da carga horária congelada no snapshot. Usado na
 * página "Meus certificados" e na prévia de emissão.
 *
 * Módulo puro e client-safe. Certificados antigos não têm `reception`;
 * nesse caso a diferença entre o total e as atividades é exibida como
 * "outros créditos" (recepção), desde que o total não tenha sido ajustado
 * manualmente.
 */

export interface WorkloadBreakdownLine {
	key: string;
	group: "activity" | "reception" | "other";
	label: string;
	meta: string | null;
	minutes: number;
}

type BreakdownSnapshot = Pick<
	CertificateSnapshot,
	"activities" | "workloadMinutes"
> & {
	reception?: CertificateSnapshot["reception"] | null;
	overrides?: CertificateSnapshot["overrides"] | null;
};

function shortDay(instant: string | null | undefined): string | null {
	if (!instant) return null;
	const date = new Date(instant);
	if (Number.isNaN(date.getTime())) return null;
	return formatInstant(date, DEFAULT_TIME_ZONE, {
		day: "2-digit",
		month: "2-digit",
	});
}

function shortRange(
	start: string | null | undefined,
	end: string | null | undefined,
): string | null {
	const first = shortDay(start);
	const last = shortDay(end);
	if (!first) return null;
	if (!last || first === last) return first;
	return `${first} a ${last}`;
}

function dayLabel(day: string): string {
	const [, month, date] = day.split("-");
	if (!month || !date) return day;
	return `${date}/${month}`;
}

export function buildWorkloadBreakdown(
	snapshot: BreakdownSnapshot,
): WorkloadBreakdownLine[] {
	const activities = [...snapshot.activities].sort(
		(a, b) =>
			new Date(a.dateStart).getTime() - new Date(b.dateStart).getTime(),
	);
	const lines: WorkloadBreakdownLine[] = activities.map((activity) => ({
		key: `activity:${activity.id}`,
		group: "activity",
		label: activity.title,
		meta: shortRange(activity.dateStart, activity.dateEnd),
		minutes: activity.durationMinutes,
	}));

	const reception = snapshot.reception ?? [];
	const creditsByPeriod = new Map<
		string,
		{ label: string; minutes: number; days: Set<string> }
	>();
	for (const credit of reception) {
		const key = credit.periodLabel ?? "fixed";
		const entry = creditsByPeriod.get(key) ?? {
			label: credit.periodLabel
				? `Recepção — ${credit.periodLabel}`
				: "Recepção",
			minutes: 0,
			days: new Set<string>(),
		};
		entry.minutes += credit.minutes;
		entry.days.add(credit.day);
		creditsByPeriod.set(key, entry);
	}

	for (const [key, credit] of creditsByPeriod) {
		const days = [...credit.days].sort();
		lines.push({
			key: `reception:${key}`,
			group: "reception",
			label: credit.label,
			meta:
				days.length === 1 ? dayLabel(days[0]!) : `${days.length} dias`,
			minutes: credit.minutes,
		});
	}

	const activitiesMinutes = activities.reduce(
		(total, activity) => total + activity.durationMinutes,
		0,
	);
	const overridden = snapshot.overrides?.workloadMinutes !== undefined;
	const unaccounted = snapshot.workloadMinutes - activitiesMinutes;
	if (!overridden && reception.length === 0 && unaccounted > 0) {
		lines.push({
			key: "other:reception",
			group: "other",
			label: "Recepção e outros créditos",
			meta: null,
			minutes: unaccounted,
		});
	}

	return lines;
}
