// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { RichTextEditor } from "./rich-text-editor";

afterEach(() => {
	window.getSelection()?.removeAllRanges();
	document.body.innerHTML = "";
});

function selectText(container: HTMLElement, text: string, offset = 1) {
	const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
	let node: Node | null = null;
	while ((node = walker.nextNode())) {
		if (node.textContent?.includes(text)) break;
	}
	if (!node) throw new Error(`texto não encontrado: ${text}`);
	const range = document.createRange();
	range.setStart(node, Math.min(offset, node.textContent?.length ?? 0));
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

describe("RichTextEditor toolbar", () => {
	it("marca negrito quando o caret entra em texto em negrito", async () => {
		render(
			<RichTextEditor
				value="**negrito**"
				onChange={() => {}}
				placeholders={[]}
				previewMode="none"
			/>,
		);
		const editor = screen.getByRole("textbox");
		selectText(editor, "negrito");
		await act(async () => {
			document.dispatchEvent(new Event("selectionchange"));
		});
		expect(
			screen.getByRole("button", { name: "Negrito (Ctrl+B)" }),
		).toHaveAttribute("aria-pressed", "true");
	});
});
