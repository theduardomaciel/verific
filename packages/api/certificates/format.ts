import { formatInstant } from "@verific/drizzle/time";

/** "40 horas", "1 hora", "40 horas e 30 minutos", "45 minutos". */
export function formatWorkloadMinutes(minutes: number): string {
	const safe = Math.max(0, Math.round(minutes));
	const hours = Math.floor(safe / 60);
	const rest = safe % 60;
	if (hours === 0) return `${rest} ${rest === 1 ? "minuto" : "minutos"}`;
	const hourText = `${hours} ${hours === 1 ? "hora" : "horas"}`;
	if (rest === 0) return hourText;
	return `${hourText} e ${rest} ${rest === 1 ? "minuto" : "minutos"}`;
}

function parts(instant: Date | string, timeZone: string) {
	const date = new Date(instant);
	return {
		day: Number(formatInstant(date, timeZone, { day: "2-digit" })),
		month: formatInstant(date, timeZone, { month: "long" }),
		year: formatInstant(date, timeZone, { year: "numeric" }),
	};
}

/** "26 a 30 de outubro de 2026", "28 de outubro a 2 de novembro de 2026". */
export function formatDateRange(
	start: Date | string,
	end: Date | string,
	timeZone: string,
): string {
	const first = parts(start, timeZone);
	const last = parts(end, timeZone);
	if (
		first.day === last.day &&
		first.month === last.month &&
		first.year === last.year
	) {
		return `${first.day} de ${first.month} de ${first.year}`;
	}
	if (first.month === last.month && first.year === last.year) {
		return `${first.day} a ${last.day} de ${last.month} de ${last.year}`;
	}
	if (first.year === last.year) {
		return `${first.day} de ${first.month} a ${last.day} de ${last.month} de ${last.year}`;
	}
	return `${first.day} de ${first.month} de ${first.year} a ${last.day} de ${last.month} de ${last.year}`;
}

/** "no dia 26 de outubro de 2026" ou "dos dias 26 a 30 de outubro de 2026". */
export function formatDateRangePhrase(
	start: Date | string,
	end: Date | string,
	timeZone: string,
): string {
	const first = parts(start, timeZone);
	const last = parts(end, timeZone);
	if (
		first.day === last.day &&
		first.month === last.month &&
		first.year === last.year
	) {
		return `no dia ${first.day} de ${first.month} de ${first.year}`;
	}
	if (first.month === last.month && first.year === last.year) {
		return `dos dias ${first.day} a ${last.day} de ${last.month} de ${last.year}`;
	}
	return `de ${first.day} de ${first.month} a ${last.day} de ${last.month} de ${last.year}`;
}

function slug(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
}

/** Nome previsível do download. */
export function certificateFileName(input: {
	eventName: string;
	kind: string;
	holderName: string;
	activityTitle?: string | null;
}): string {
	const parts = [
		"certificado",
		slug(input.eventName),
		slug(input.kind),
		input.activityTitle ? slug(input.activityTitle) : null,
		slug(input.holderName),
	].filter(Boolean);
	return `${parts.join("-")}.pdf`;
}
