// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { applyWeightToRange } from "./editor-weight";
import { selectPlaceholderChip } from "./placeholder-chip";
import {
	normalizeEditorText,
	readRichTextStyleState,
	serializeEditor,
	valueToHtml,
} from "./rich-text-editor";

function mount(html: string): HTMLElement {
	const root = document.createElement("div");
	root.innerHTML = html;
	document.body.append(root);
	return root;
}

function selectInside(node: Node, offset: number): void {
	const range = document.createRange();
	range.setStart(node, offset);
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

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
	it("detecta estilo no texto em volta do caret", () => {
		const root = mount("<b>negrito</b>");
		selectInside(root.querySelector("b")!.firstChild!, 2);
		expect(readRichTextStyleState(root)).toEqual({
			bold: true,
			italic: false,
			underline: false,
			strike: false,
			// O `**` relativo a um bloco 400 é o degrau 700.
			weight: 700,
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
			weight: 400,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});
});

describe("peso e negrito no mesmo eixo", () => {
	it("peso numérico não arma o botão de negrito", () => {
		// Antes o botão derivava de `>= 600` e ficava preso: aparecia ativo e
		// clicar não tinha o que desligar.
		const root = mount('<span style="font-weight: 600">Ana</span>');
		selectInside(root.querySelector("span")!.firstChild!, 1);
		expect(readRichTextStyleState(root)).toEqual({
			bold: false,
			italic: false,
			underline: false,
			strike: false,
			weight: 600,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("o peso efetivo do negrito segue o peso do bloco", () => {
		const root = mount("<b>Ana</b>");
		selectInside(root.querySelector("b")!.firstChild!, 1);
		// O degrau tem piso 700: de um bloco 300 o `**` imprime 700.
		expect(readRichTextStyleState(root, 300).weight).toBe(700);
		expect(readRichTextStyleState(root, 700).weight).toBe(900);
		window.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("lê o peso do trecho quando a seleção começa num limite do bloco", () => {
		const root = mount("Ana <b>Souza</b> Lima");
		const bold = root.querySelector("b")!;
		const range = document.createRange();
		// É assim que o navegador ancora uma seleção que começa num limite de
		// linha (depois de um `<br>`): no elemento pai, com um deslocamento
		// entre filhos. Ler o pai devolvia o peso do bloco — a toolbar mostrava
		// o padrão do parágrafo num trecho em negrito.
		range.setStart(
			root,
			Array.prototype.indexOf.call(root.childNodes, bold),
		);
		range.setEnd(bold.firstChild!, 5);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		expect(readRichTextStyleState(root, 300)).toMatchObject({
			bold: true,
			weight: 700,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("lê o peso do trecho anterior com o caret solto num limite do bloco", () => {
		const root = mount("Ana <b>Souza</b> Lima");
		const bold = root.querySelector("b")!;
		const selection = window.getSelection()!;
		const range = document.createRange();
		range.setStart(
			root,
			Array.prototype.indexOf.call(root.childNodes, bold) + 1,
		);
		range.collapse(true);
		selection.removeAllRanges();
		selection.addRange(range);
		expect(readRichTextStyleState(root, 300).weight).toBe(700);
		selection.removeAllRanges();
		root.remove();
	});

	it("segue o primeiro caractere selecionado, não a âncora", () => {
		const root = mount("Ana <b>Souza</b> Lima");
		const bold = root.querySelector("b")!;
		const range = document.createRange();
		// O Firefox ancora o início no fim do nó anterior, onde nada está
		// selecionado — a âncora é o texto "Ana ", e o trecho é "Souza".
		range.setStart(bold.previousSibling!, 4);
		range.setEnd(bold.firstChild!, 5);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		expect(readRichTextStyleState(root, 300)).toMatchObject({
			bold: true,
			weight: 700,
		});
		window.getSelection()?.removeAllRanges();
		root.remove();
	});

	it("aplica o peso no trecho e tira o `b` que estava dentro", () => {
		const root = mount("a <b>Ana</b> b");
		const range = document.createRange();
		const bold = root.querySelector("b")!;
		range.setStartBefore(bold);
		range.setEndAfter(bold);
		applyWeightToRange(range, 600, 400);
		expect(root.querySelector("b")).toBeNull();
		expect(root.querySelector("span")?.style.fontWeight).toBe("600");
		expect(serializeEditor(root)).toBe("a {600}Ana{/} b");
		root.remove();
	});

	it("trocar o peso de um trecho já envolvido não deixa peso por fora", () => {
		const root = mount("a Ana b");
		const text = root.firstChild!;
		const first = document.createRange();
		first.setStart(text, 2);
		first.setEnd(text, 5);
		applyWeightToRange(first, 600, 400);
		const second = window.getSelection()!.getRangeAt(0);
		applyWeightToRange(second, 400, 400);
		// Voltar ao peso do bloco não deixa invólucro nenhum.
		expect(root.querySelectorAll("span")).toHaveLength(0);
		expect(serializeEditor(root)).toBe("a Ana b");
		root.remove();
	});

	it("não pesa só o espaço que o duplo clique arrasta junto", () => {
		const root = mount("a Ana b");
		const text = root.firstChild!;
		const range = document.createRange();
		// O duplo clique pega a palavra e o espaço seguinte.
		range.setStart(text, 2);
		range.setEnd(text, 6);
		applyWeightToRange(range, 700, 400);
		expect(serializeEditor(root)).toBe("a **Ana** b");
		root.remove();
	});

	it("o peso novo vale para o trecho inteiro, sem herdar o de dentro", () => {
		const root = mount('a <span style="font-weight: 600">Ana</span> b');
		const range = document.createRange();
		range.selectNodeContents(root);
		applyWeightToRange(range, 700, 400);
		// Dois pesos na mesma seleção fariam o seletor mostrar o de dentro.
		expect(root.querySelectorAll("span")).toHaveLength(1);
		expect(serializeEditor(root)).toBe("**a Ana b**");
		root.remove();
	});
});
