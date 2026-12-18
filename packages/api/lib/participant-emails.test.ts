import { describe, expect, it } from "vitest";

import { buildParticipantEmailList, csvCell } from "./participant-emails";

const joined = new Date("2026-10-26T12:00:00.000Z");

describe("csvCell", () => {
	it("só põe aspas quando precisa", () => {
		expect(csvCell("Ana Paula")).toBe("Ana Paula");
		expect(csvCell("Silva, João")).toBe('"Silva, João"');
		expect(csvCell('aspas "no" meio')).toBe('"aspas ""no"" meio"');
		expect(csvCell("linha\nquebrada")).toBe('"linha\nquebrada"');
	});

	it("não deixa a planilha executar um nome como fórmula", () => {
		expect(csvCell("=1+1")).toBe("'=1+1");
		expect(csvCell("@ana")).toBe("'@ana");
	});
});

describe("buildParticipantEmailList", () => {
	it("exporta nome e e-mail em CSV, ordenado por nome", () => {
		const list = buildParticipantEmailList([
			{ name: "Bruno Lima", email: "bruno@ufal.br", joinedAt: joined },
			{ name: "Ana Souza", email: "ana@ufal.br", joinedAt: null },
		]);

		expect(list.emails).toEqual(["ana@ufal.br", "bruno@ufal.br"]);
		expect(list.csv).toBe(
			[
				"nome,email,inscrito_em",
				"Ana Souza,ana@ufal.br,",
				"Bruno Lima,bruno@ufal.br,2026-10-26T12:00:00.000Z",
				"",
			].join("\n"),
		);
		expect(list.total).toBe(2);
	});

	it("conta duplicata e e-mail inválido em vez de exportar em silêncio", () => {
		const list = buildParticipantEmailList([
			{ name: "Ana Souza", email: "Ana@UFAL.br", joinedAt: null },
			{ name: "Ana Souza (2)", email: "ana@ufal.br ", joinedAt: null },
			{ name: "Sem e-mail", email: "   ", joinedAt: null },
		]);

		expect(list.emails).toEqual(["ana@ufal.br"]);
		expect(list.total).toBe(1);
		expect(list.duplicates).toBe(1);
		expect(list.invalid).toBe(1);
	});

	it("mantém o nome com vírgula dentro de uma célula só", () => {
		const list = buildParticipantEmailList([
			{ name: "Silva, João", email: "joao@ufal.br", joinedAt: null },
		]);

		const [, row] = list.csv.split("\n");
		expect(row).toBe('"Silva, João",joao@ufal.br,');
	});
});
