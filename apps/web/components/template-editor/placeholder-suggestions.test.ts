import { describe, expect, it } from "vitest";

import {
	filterPlaceholders,
	findSuggestionMatch,
} from "./placeholder-suggestions";

describe("findSuggestionMatch", () => {
	it("detecta / no começo ou depois de espaço", () => {
		expect(findSuggestionMatch("/")).toEqual({ query: "", trigger: "/" });
		expect(findSuggestionMatch("texto /activ")).toEqual({
			query: "activ",
			trigger: "/",
		});
	});

	it("não confunde / dentro de uma palavra", () => {
		expect(findSuggestionMatch("a/b")).toBeNull();
	});

	it("detecta {{ em qualquer posição", () => {
		expect(findSuggestionMatch("texto {{participant")).toEqual({
			query: "participant",
			trigger: "{{",
		});
		expect(findSuggestionMatch("{{form:cur")).toEqual({
			query: "form:cur",
			trigger: "{{",
		});
	});

	it("ignora texto sem gatilho", () => {
		expect(findSuggestionMatch("texto normal")).toBeNull();
	});
});

describe("filterPlaceholders", () => {
	const items = [
		{ key: "participant_name", label: "Nome do participante" },
		{ key: "activity_title", label: "Título da atividade" },
		{ key: "form:curso", label: "Curso" },
	];

	it("filtra por chave e rótulo", () => {
		expect(filterPlaceholders(items, "nome")).toEqual([items[0]]);
		expect(filterPlaceholders(items, "atividade")).toEqual([items[1]]);
		expect(filterPlaceholders(items, "CURSO")).toEqual([items[2]]);
	});

	it("devolve tudo sem busca, respeitando o limite", () => {
		expect(filterPlaceholders(items, "")).toEqual(items);
		expect(filterPlaceholders(items, "", 2)).toHaveLength(2);
	});

	it("não corta a lista de sugestões por padrão", () => {
		const many = Array.from({ length: 12 }, (_, index) => ({
			key: `field_${index}`,
			label: `Campo ${index}`,
		}));
		expect(filterPlaceholders(many, "")).toHaveLength(12);
	});
});
