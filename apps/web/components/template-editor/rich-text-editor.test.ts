// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { selectPlaceholderChip } from "./placeholder-chip";
import {
	normalizeEditorText,
	readRichTextStyleState,
	serializeEditor,
	valueToHtml,
} from "./rich-text-editor";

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
		// 700 é o degrau de ênfase de um bloco 400, então continua sendo `**`;
		// 600 não é alcançável pelo `**` e vira token absoluto.
		expect(serialize('<span style="font-weight: 700">forte</span>')).toBe(
			"**forte**",
		);
		expect(serialize('<span style="font-weight: 600">forte</span>')).toBe(
			"{600}forte{/}",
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
		expect(
			serialize(
				'<u><span data-placeholder="participant_name">Nome</span></u>',
			),
		).toBe("__{{participant_name}}__");
		expect(
			serialize(
				'<s><span data-placeholder="participant_name">Nome</span></s>',
			),
		).toBe("~~{{participant_name}}~~");
	});

	it("preserva texto digitado depois de um campo", () => {
		expect(
			serialize(
				'<span data-placeholder="participant_name">Nome</span>\u200B texto',
			),
		).toBe("{{participant_name}} texto");
	});

	it("deixa um ponto de caret depois de um campo no fim do texto", () => {
		const html = valueToHtml(
			"{{participant_name}}",
			new Map([["participant_name", "Nome"]]),
		);
		const root = document.createElement("div");
		root.innerHTML = html;
		const chip = root.querySelector("[data-placeholder]");
		expect(chip?.nextSibling?.nodeType).toBe(Node.TEXT_NODE);
		expect(chip?.nextSibling?.textContent).toBe("\u200B");
		expect(serializeEditor(root)).toBe("{{participant_name}}");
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

describe("normalizeEditorText", () => {
	it("normaliza espaços das linhas como o preview", () => {
		expect(normalizeEditorText("  a   b  \n https://x  \n\n\n c ")).toBe(
			"a b\nhttps://x\n\nc",
		);
	});

	it("preserva os placeholders", () => {
		expect(normalizeEditorText("  Olá {{participant_name}}  ")).toBe(
			"Olá {{participant_name}}",
		);
	});
});

describe("readRichTextStyleState", () => {
	function mount(html: string) {
		const root = document.createElement("div");
		root.innerHTML = html;
		document.body.append(root);
		return root;
	}

	function selectInside(node: Node, offset: number) {
		const range = document.createRange();
		range.setStart(node, offset);
		range.collapse(true);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	it("detecta estilo no texto em volta do caret", () => {
		const root = mount("<b>negrito</b>");
		selectInside(root.querySelector("b")!.firstChild!, 2);
		expect(readRichTextStyleState(root)).toEqual({
			bold: true,
			italic: false,
			underline: false,
			strike: false,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("detecta estilo no chip selecionado", () => {
		const root = mount('<u><span data-placeholder="x">Nome</span></u>');
		selectPlaceholderChip(root.querySelector("[data-placeholder]")!);
		expect(readRichTextStyleState(root)).toEqual({
			bold: false,
			italic: false,
			underline: true,
			strike: false,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});
});
