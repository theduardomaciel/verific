// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { createPlaceholderChip, findAdjacentChip } from "./placeholder-chip";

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
