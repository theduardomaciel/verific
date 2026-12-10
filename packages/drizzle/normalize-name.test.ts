import { describe, expect, it } from "vitest";

import { isAllLower, isAllUpper, normalizeDisplayName } from "./normalize-name";

describe("normalizeDisplayName", () => {
	it("converte nomes totalmente em maiúsculas para título", () => {
		expect(normalizeDisplayName("JOAO DA SILVA")).toBe("Joao da Silva");
		expect(normalizeDisplayName("MARIA APARECIDA DOS SANTOS")).toBe(
			"Maria Aparecida dos Santos",
		);
	});

	it("converte nomes totalmente em minúsculas para título", () => {
		expect(normalizeDisplayName("joao da silva")).toBe("Joao da Silva");
		expect(normalizeDisplayName("ana paula de souza")).toBe(
			"Ana Paula de Souza",
		);
	});

	it("converte nomes dominados por maiúsculas para título", () => {
		expect(normalizeDisplayName("Sóstenes DA SILVA AGOSTINHO JÚNIOR")).toBe(
			"Sóstenes da Silva Agostinho Júnior",
		);
		expect(normalizeDisplayName("JOAO da SILVA")).toBe("Joao da Silva");
	});

	it("preserva nomes mistos com maioria de minúsculas", () => {
		expect(normalizeDisplayName("Beatriz Da Silva Ataíde Lima Rêgo")).toBe(
			"Beatriz da Silva Ataíde Lima Rêgo",
		);
		expect(
			normalizeDisplayName("SECOMP - Semana de Computação IC - UFAL"),
		).toBe("SECOMP - Semana de Computação IC - UFAL");
	});

	it("minusculiza partículas no meio de nomes mistos", () => {
		expect(normalizeDisplayName("Alan Lima Dos Santos")).toBe(
			"Alan Lima dos Santos",
		);
		expect(normalizeDisplayName("McDonald Da Silva")).toBe(
			"McDonald da Silva",
		);
		// "A" no meio é inicial, não a partícula "a".
		expect(normalizeDisplayName("Yuri M A de A")).toBe("Yuri M A de A");
	});

	it("preserva nomes já capitalizados corretamente", () => {
		expect(normalizeDisplayName("João da Silva")).toBe("João da Silva");
		expect(normalizeDisplayName("McDonald")).toBe("McDonald");
		expect(normalizeDisplayName("iPhone")).toBe("iPhone");
	});

	it("mantém partículas minúsculas no meio do nome", () => {
		expect(normalizeDisplayName("JOSE DE ASSIS E SILVA")).toBe(
			"Jose de Assis e Silva",
		);
		expect(normalizeDisplayName("DAS DORES")).toBe("Das Dores");
	});

	it("trata apóstrofos", () => {
		expect(normalizeDisplayName("D'AVILA")).toBe("D'Avila");
		expect(normalizeDisplayName("MARIA D'AVILA")).toBe("Maria d'Avila");
		expect(normalizeDisplayName("MARIA D'ÁVILA")).toBe("Maria d'Ávila");
	});

	it("trata nomes compostos com hífen", () => {
		expect(normalizeDisplayName("ANA-MARIA SILVA")).toBe("Ana-Maria Silva");
		expect(normalizeDisplayName("JOAO-DA-SILVA")).toBe("Joao-da-Silva");
	});

	it("mantém números romanos em maiúsculas", () => {
		expect(normalizeDisplayName("ANA PAULA DE SOUZA III")).toBe(
			"Ana Paula de Souza III",
		);
		expect(normalizeDisplayName("JOAO SILVA IV")).toBe("Joao Silva IV");
		expect(normalizeDisplayName("MARIA CIVIL")).toBe("Maria Civil");
	});

	it("normaliza espaços sem mexer na caixa de nomes mistos", () => {
		expect(normalizeDisplayName("  João   da   Silva  ")).toBe(
			"João da Silva",
		);
	});

	it("devolve vazio para entrada vazia", () => {
		expect(normalizeDisplayName("   ")).toBe("");
	});
});

describe("isAllUpper / isAllLower", () => {
	it("ignora pontuação e números", () => {
		expect(isAllUpper("JOAO 3")).toBe(true);
		expect(isAllLower("joao 3")).toBe(true);
		expect(isAllUpper("Joao")).toBe(false);
		expect(isAllLower("Joao")).toBe(false);
	});

	it("exige ao menos uma letra", () => {
		expect(isAllUpper("123")).toBe(false);
		expect(isAllLower("123")).toBe(false);
	});
});
