// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { useEditorShortcuts } from "./use-editor-shortcuts";

function press(key: string, options: KeyboardEventInit = {}) {
	const event = new KeyboardEvent("keydown", {
		key,
		ctrlKey: true,
		bubbles: true,
		...options,
	});
	window.dispatchEvent(event);
	return event;
}

function selectDocumentText() {
	const span = document.createElement("span");
	span.textContent = "texto da interface";
	document.body.appendChild(span);
	const range = document.createRange();
	range.selectNodeContents(span);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
	return span;
}

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.innerHTML = "";
});

describe("useEditorShortcuts", () => {
	it("copia elementos quando não há texto nativo selecionado", () => {
		const copy = vi.fn();
		renderHook(() => useEditorShortcuts({ copy }));
		press("c");
		expect(copy).toHaveBeenCalledTimes(1);
	});

	it("não intercepta Ctrl+C quando há texto de interface selecionado", () => {
		const copy = vi.fn();
		selectDocumentText();
		renderHook(() => useEditorShortcuts({ copy }));
		press("c");
		expect(copy).not.toHaveBeenCalled();
	});

	it("mantém o comportamento nativo dentro de um campo de texto", () => {
		const copy = vi.fn();
		const input = document.createElement("input");
		document.body.appendChild(input);
		renderHook(() => useEditorShortcuts({ copy }));
		input.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "c",
				ctrlKey: true,
				bubbles: true,
			}),
		);
		expect(copy).not.toHaveBeenCalled();
	});

	it("aplica undo do layout dentro de um editor rich text", () => {
		const undo = vi.fn();
		const editor = document.createElement("div");
		editor.contentEditable = "true";
		editor.setAttribute("role", "textbox");
		document.body.appendChild(editor);
		renderHook(() => useEditorShortcuts({ undo }));
		editor.dispatchEvent(
			new KeyboardEvent("keydown", {
				key: "z",
				ctrlKey: true,
				bubbles: true,
			}),
		);
		expect(undo).toHaveBeenCalledTimes(1);
	});
});
