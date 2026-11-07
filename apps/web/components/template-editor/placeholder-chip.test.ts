// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import {
	chipAtCaret,
	createPlaceholderChip,
	chipFromNode,
	findAdjacentChip,
	insertSpaceAfterChip,
	selectChipAtCaret,
	removePlaceholderChip,
	selectPlaceholderChip,
	selectedPlaceholderChips,
	syncPlaceholderChipSelection,
	togglePlaceholderStyle,
} from "./placeholder-chip";
import { serializeEditor } from "./rich-text-editor";

function chip(): HTMLSpanElement {
	return createPlaceholderChip("participant_name", "Nome");
}

describe("findAdjacentChip", () => {
	it("encontra o chip imediatamente antes do caret no âncora", () => {
		const root = document.createElement("div");
		const node = chip();
		const tail = document.createTextNode("\u200B");
		root.append(node, tail);

		expect(findAdjacentChip(tail, 1, "back")).toBe(node);
		expect(findAdjacentChip(tail, 0, "back")).toBe(node);
	});

	it("pula o âncora invisível quando o caret está depois dele", () => {
		const root = document.createElement("div");
		const node = chip();
		root.append(node, document.createTextNode("\u200B"));

		expect(findAdjacentChip(root, root.childNodes.length, "back")).toBe(
			node,
		);
	});

	it("encontra o próximo chip no Delete", () => {
		const root = document.createElement("div");
		const before = document.createTextNode("texto");
		const node = chip();
		root.append(before, node);

		expect(findAdjacentChip(before, before.length, "forward")).toBe(node);
	});

	it("não atravessa texto normal", () => {
		const root = document.createElement("div");
		const node = chip();
		const normal = document.createTextNode("texto");
		root.append(node, normal);

		expect(
			findAdjacentChip(root, root.childNodes.length, "back"),
		).toBeNull();
	});
});

function mountRoot() {
	const root = document.createElement("div");
	document.body.append(root);
	return root;
}

function selectInsideChip(node: HTMLElement) {
	const text = node.firstChild;
	if (!text) throw new Error("chip sem texto");
	const range = document.createRange();
	range.setStart(text, 0);
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

describe("chip sob o caret", () => {
	it("detecta o chip quando o caret está dentro dele", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		selectInsideChip(node);

		expect(chipFromNode(node.firstChild)).toBe(node);
		expect(chipAtCaret()).toBe(node);
		expect(selectChipAtCaret()).toBe(true);
		expect(chipAtCaret()).toBeNull();
		expect(node.getAttribute("data-chip-selected")).toBe("true");
		root.remove();
	});

	it("Backspace dentro do chip remove o placeholder", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		removePlaceholderChip(node);

		expect(root.contains(node)).toBe(false);
		root.remove();
	});

	it("espaço dentro do chip sai dele e insere o espaço depois", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);

		expect(insertSpaceAfterChip(node)).toBe(true);
		expect(serializeEditor(root)).toBe("{{participant_name}} ");
		root.remove();
	});
});

describe("seleção em caixa do chip", () => {
	it("marca o chip selecionado e limpa ao sair", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		selectPlaceholderChip(node);
		expect(node.getAttribute("data-chip-selected")).toBe("true");

		const text = document.createTextNode("texto");
		root.append(text);
		const range = document.createRange();
		range.setStart(text, 0);
		range.collapse(true);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		syncPlaceholderChipSelection(root);
		expect(node.getAttribute("data-chip-selected")).toBeNull();
		root.remove();
	});

	it("não seleciona o chip quando o caret está apenas ao lado", () => {
		const root = mountRoot();
		const node = chip();
		const tail = document.createTextNode("\u200B");
		root.append(node, tail);
		const range = document.createRange();
		range.setStart(tail, 1);
		range.collapse(true);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
		expect(selectedPlaceholderChips(root)).toEqual([]);
		root.remove();
	});
});

describe("decoração de chips", () => {
	it("aplica e remove negrito em um placeholder", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		selectInsideChip(node);
		expect(togglePlaceholderStyle(root, "bold")).toBe(true);
		expect(serializeEditor(root)).toBe("**{{participant_name}}**");

		selectInsideChip(node);
		expect(togglePlaceholderStyle(root, "bold")).toBe(true);
		expect(serializeEditor(root)).toBe("{{participant_name}}");
		root.remove();
	});

	it("aplica estilo no chip selecionado inteiro (duplo clique)", () => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		selectPlaceholderChip(node);
		expect(togglePlaceholderStyle(root, "bold")).toBe(true);
		expect(serializeEditor(root)).toBe("**{{participant_name}}**");
		root.remove();
	});

	it.each([
		["italic", "^^"],
		["underline", "__"],
		["strikeThrough", "~~"],
	] as const)("aplica %s no placeholder", (command, marker) => {
		const root = mountRoot();
		const node = chip();
		root.append(node);
		selectInsideChip(node);
		expect(togglePlaceholderStyle(root, command)).toBe(true);
		expect(serializeEditor(root)).toBe(
			`${marker}{{participant_name}}${marker}`,
		);
		root.remove();
	});
});
