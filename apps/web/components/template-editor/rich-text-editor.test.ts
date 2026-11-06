// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { serializeEditor } from "./rich-text-editor";

function serialize(html: string): string {
	const root = document.createElement("div");
	root.innerHTML = html;
	return serializeEditor(root);
}

describe("serializeEditor", () => {
	it("serializa marcações semânticas", () => {
		expect(serialize("<strong>negrito</strong>")).toBe("**negrito**");
		expect(serialize("<em>itálico</em>")).toBe("^^itálico^^");
		expect(serialize("<u>sublinhado</u>")).toBe("__sublinhado__");
		expect(serialize("<s>riscado</s>")).toBe("~~riscado~~");
	});

	it("remove o negrito quando o browser desliga o peso dentro de <strong>", () => {
		expect(
			serialize(
				'<strong><span style="font-weight: normal">sem negrito</span></strong>',
			),
		).toBe("sem negrito");
		expect(serialize('<b style="font-weight: 400">sem negrito</b>')).toBe(
			"sem negrito",
		);
	});

	it("entende peso explícito fora de tags semânticas", () => {
		expect(serialize('<span style="font-weight: 700">forte</span>')).toBe(
			"**forte**",
		);
		expect(serialize('<span style="font-weight: 600">forte</span>')).toBe(
			"**forte**",
		);
	});

	it("combina estilos aninhados", () => {
		expect(serialize("<strong><em>ambos</em></strong>")).toBe(
			"^^**ambos**^^",
		);
	});

	it("serializa chips de campo, inclusive dentro de negrito", () => {
		expect(
			serialize('<span data-placeholder="participant_name">Nome</span>'),
		).toBe("{{participant_name}}");
		expect(
			serialize(
				'<strong><span data-placeholder="participant_name">Nome</span></strong>',
			),
		).toBe("**{{participant_name}}**");
	});

	it("preserva texto digitado depois de um campo", () => {
		expect(
			serialize(
				'<span data-placeholder="participant_name">Nome</span>\u200B texto',
			),
		).toBe("{{participant_name}} texto");
	});

	it("preserva quebras de linha e remove o caractere invisível", () => {
		expect(serialize("a\u200B<br>b")).toBe("a\nb");
		expect(serialize("<div>a</div><div>b</div>")).toBe("a\nb");
	});

	it("preserva sublinhado e riscado por estilo inline", () => {
		expect(
			serialize('<span style="text-decoration: underline">sub</span>'),
		).toBe("__sub__");
		expect(
			serialize(
				'<span style="text-decoration: line-through">risco</span>',
			),
		).toBe("~~risco~~");
	});
});
