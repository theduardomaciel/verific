import { describe, expect, it } from "vitest";

import {
	formatDateRange,
	formatDateRangePhrase,
	formatWorkloadMinutes,
} from "./format";

const TZ = "America/Sao_Paulo";

describe("formatWorkloadMinutes", () => {
	it("formata horas e minutos", () => {
		expect(formatWorkloadMinutes(40 * 60)).toBe("40 horas");
		expect(formatWorkloadMinutes(60)).toBe("1 hora");
		expect(formatWorkloadMinutes(40 * 60 + 30)).toBe(
			"40 horas e 30 minutos",
		);
		expect(formatWorkloadMinutes(45)).toBe("45 minutos");
		expect(formatWorkloadMinutes(90)).toBe("1 hora e 30 minutos");
	});
});

describe("formatDateRange", () => {
	it("formata intervalo no mesmo mês", () => {
		expect(
			formatDateRange(
				"2026-10-26T12:00:00.000Z",
				"2026-10-30T12:00:00.000Z",
				TZ,
			),
		).toBe("26 a 30 de outubro de 2026");
		expect(
			formatDateRangePhrase(
				"2026-10-26T12:00:00.000Z",
				"2026-10-30T12:00:00.000Z",
				TZ,
			),
		).toBe("dos dias 26 a 30 de outubro de 2026");
	});

	it("formata intervalo entre meses", () => {
		expect(
			formatDateRange(
				"2026-10-28T12:00:00.000Z",
				"2026-11-02T12:00:00.000Z",
				TZ,
			),
		).toBe("28 de outubro a 2 de novembro de 2026");
	});

	it("formata um único dia", () => {
		expect(
			formatDateRangePhrase(
				"2026-10-26T12:00:00.000Z",
				"2026-10-26T18:00:00.000Z",
				TZ,
			),
		).toBe("no dia 26 de outubro de 2026");
	});
});
