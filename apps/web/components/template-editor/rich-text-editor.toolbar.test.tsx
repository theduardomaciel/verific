// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import {
	RichTextEditor,
	serializeEditor,
	valueToHtml,
} from "./rich-text-editor";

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

describe("peso explícito no texto", () => {
	it("só oferece o controle quando a família tem mais de uma face", () => {
		const { rerender } = render(
			<RichTextEditor
				value=""
				onChange={() => {}}
				placeholders={[]}
				previewMode="none"
				weights={[400]}
			/>,
		);
		expect(screen.queryByLabelText("Peso da fonte")).toBeNull();
		rerender(
			<RichTextEditor
				value=""
				onChange={() => {}}
				placeholders={[]}
				previewMode="none"
				weights={[300, 400, 700]}
			/>,
		);
		expect(screen.getByLabelText("Peso da fonte")).toBeTruthy();
	});

	it("grava o trecho como token e o lê de volta", () => {
		expect(valueToHtml("{600}Ana{/}", new Map())).toContain(
			"font-weight:600",
		);
		const host = document.createElement("div");
		host.innerHTML = '<span style="font-weight: 600;">Ana</span>';
		expect(serializeEditor(host)).toBe("{600}Ana{/}");
	});

	it("no bloco 700, o degrau de ênfase é 900", () => {
		const emphasized = document.createElement("div");
		emphasized.innerHTML = '<span style="font-weight: 900;">forte</span>';
		expect(serializeEditor(emphasized, { baseWeight: 700 })).toBe(
			"**forte**",
		);
		const same = document.createElement("div");
		same.innerHTML = '<span style="font-weight: 700;">igual</span>';
		expect(serializeEditor(same, { baseWeight: 700 })).toBe("igual");
	});

	it("peso normal não vira token", () => {
		const host = document.createElement("div");
		host.innerHTML = 'Olá <span style="font-weight: normal;">Ana</span>';
		expect(serializeEditor(host)).toBe("Olá Ana");
	});
});

describe("seletor de peso do trecho", () => {
	it("acompanha o peso do trecho sob o caret, mesmo quando só o peso muda", async () => {
		render(
			<RichTextEditor
				value="{600}Ana{/} Souza"
				onChange={() => {}}
				placeholders={[]}
				previewMode="none"
				weights={[300, 400, 600, 800]}
				family="Inter"
			/>,
		);
		const editor = screen.getByRole("textbox");
		selectText(editor, "Ana");
		await act(async () => {
			document.dispatchEvent(new Event("selectionchange"));
		});
		expect(screen.getByLabelText("Peso da fonte").textContent).toContain(
			"600 · SemiBold",
		);

		// Só o peso muda (600 → 800 já é "negrito" nos dois): o estado da
		// toolbar não pode ficar no valor anterior.
		const span = editor.querySelector("span[style]") as HTMLElement;
		span.style.fontWeight = "800";
		await act(async () => {
			document.dispatchEvent(new Event("selectionchange"));
		});
		expect(screen.getByLabelText("Peso da fonte").textContent).toContain(
			"800 · ExtraBold",
		);
	});

	it("edita na família do bloco, senão o peso não aparece", () => {
		render(
			<RichTextEditor
				value="Ana"
				onChange={() => {}}
				placeholders={[]}
				previewMode="none"
				baseWeight={300}
				family="Inter"
			/>,
		);
		const editor = screen.getByRole("textbox") as HTMLElement;
		expect(editor.style.fontFamily).toBe("Inter");
		expect(editor.style.fontWeight).toBe("300");
	});
});
