import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";

import { RichTextEditor } from "./rich-text-editor";

/**
 * Editor de texto num navegador de verdade.
 *
 * O jsdom não tem seleção nativa, foco real nem motor de fontes, então os bugs
 * do peso por trecho só apareciam aqui: o range "salvo" envelhecia, o span caía
 * fora da seleção e o seletor mostrava um peso que o desenho não tinha.
 */

let container: HTMLDivElement;
let root: Root;
let changes: string[];

beforeEach(() => {
	changes = [];
	container = document.createElement("div");
	document.body.append(container);
	root = createRoot(container);
});

afterEach(() => {
	root.unmount();
	container.remove();
});

/** Editor do painel: área editável em `role=textbox`. */
function editorElement(): HTMLElement {
	const editor = container.querySelector<HTMLElement>("[role='textbox']");
	if (!editor) throw new Error("editor não montado");
	return editor;
}

async function mount(
	value: string,
	options: {
		baseWeight?: number;
		weights?: number[];
	} = {},
) {
	root.render(
		<RichTextEditor
			value={value}
			onChange={(next) => changes.push(next)}
			placeholders={[{ key: "participant_name", label: "Nome" }]}
			previewMode="none"
			baseWeight={options.baseWeight ?? 400}
			weights={options.weights ?? [400, 700]}
		/>,
	);
	await expect
		.poll(() => Boolean(container.querySelector("[role='textbox']")))
		.toBe(true);
	return editorElement();
}

/** Foca o começo do texto e seleciona até `length` caracteres, pelo teclado. */
async function selectFromStart(editor: HTMLElement, length: number) {
	await userEvent.click(editor);
	await userEvent.keyboard("{Control>}{Home}{/Control}");
	for (let index = 0; index < length; index++) {
		await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
	}
}

function overlays(): { bold: HTMLElement; picker: HTMLElement } {
	const bold = container.querySelector<HTMLElement>(
		"button[title='Negrito (Ctrl+B)']",
	);
	const picker = container.querySelector<HTMLElement>(
		"[aria-label='Peso da fonte']",
	);
	if (!bold || !picker) throw new Error("toolbar não montada");
	return { bold, picker };
}

describe("peso por trecho num navegador", () => {
	it("aplica e remove o negrito numa seleção feita pelo teclado", async () => {
		const editor = await mount("Ana Souza");
		await selectFromStart(editor, 3);

		await userEvent.keyboard("{Control>}b{/Control}");
		expect(changes.at(-1)).toBe("**Ana** Souza");

		// O trecho precisa estar mesmo mais pesado no desenho, não só no estado.
		const weighted = editor.querySelector<HTMLElement>("span[style]");
		expect(weighted?.textContent).toBe("Ana");
		expect(getComputedStyle(weighted!).fontWeight).toBe("700");
		expect(overlays().picker.textContent).toContain("700 · Bold");

		await userEvent.keyboard("{Control>}b{/Control}");
		expect(changes.at(-1)).toBe("Ana Souza");
		expect(editor.querySelector("span[style]")).toBeNull();
		expect(overlays().picker.textContent).toContain("400 · Regular");
	});

	it("peso explícito não trava o botão de negrito", async () => {
		const editor = await mount("{600}Ana{/} Souza", {
			weights: [400, 600, 700],
		});
		await userEvent.click(editor);
		await userEvent.keyboard("{Control>}{Home}{/Control}");
		await userEvent.keyboard("{ArrowRight}{ArrowRight}");

		const { bold, picker } = overlays();
		expect(picker.textContent).toContain("600 · SemiBold");
		// `600` não é "negrito ligado": o botão tem de conseguir ligar e
		// desligar por cima disso.
		expect(bold.getAttribute("aria-pressed")).toBe("false");

		await selectFromStart(editor, 3);
		await userEvent.keyboard("{Control>}b{/Control}");
		expect(changes.at(-1)).toBe("**Ana** Souza");
		expect(overlays().picker.textContent).toContain("700 · Bold");

		await userEvent.keyboard("{Control>}b{/Control}");
		expect(changes.at(-1)).toBe("Ana Souza");
	});

	it("palavra com peso mostra o peso ao dar duplo clique", async () => {
		const editor = await mount("Ana {600}Souza{/} Lima", {
			weights: [400, 600, 700],
		});
		await userEvent.dblClick(
			Array.from(editor.querySelectorAll("span")).find(
				(node) => node.textContent === "Souza",
			)!,
		);
		expect(overlays().picker.textContent).toContain("600 · SemiBold");
	});

	it("campo em negrito grava o marcador em volta do campo", async () => {
		const editor = await mount("{{participant_name}} Souza");
		const chip = editor.querySelector<HTMLElement>("[data-placeholder]");
		await userEvent.dblClick(chip!);
		await userEvent.keyboard("{Control>}b{/Control}");
		expect(changes.at(-1)).toBe("**{{participant_name}}** Souza");
	});

	it("a toolbar acompanha a seleção ancorada no elemento", async () => {
		const editor = await mount("Ana **Souza** Lima", {
			baseWeight: 300,
			weights: [300, 700],
		});
		const bold = editor.querySelector("b")!;
		const parent = bold.parentElement!;
		const range = document.createRange();
		// Limite de linha: o navegador ancora no elemento pai, não no texto. Ler
		// o pai mostrava o peso do bloco no lugar do peso do trecho.
		range.setStart(
			parent,
			Array.prototype.indexOf.call(parent.childNodes, bold),
		);
		range.setEnd(bold.firstChild!, 5);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		await expect
			.poll(() => overlays().picker.textContent)
			.toContain("700 · Bold");
		expect(overlays().bold.getAttribute("aria-pressed")).toBe("true");
	});

	it("o duplo clique que arrasta o espaço seguinte pesa a palavra", async () => {
		const editor = await mount("{600}Souza{/} Lima", {
			weights: [400, 600, 700],
		});
		await userEvent.dblClick(editor.querySelector("span")!);
		await userEvent.keyboard("{Control>}b{/Control}");
		// O espaço fica fora do marcador e o peso novo vale para a palavra
		// toda, sem o `{600}` de dentro sobrevivendo.
		expect(changes.at(-1)).toBe("**Souza** Lima");
	});

	it("segue a seleção até o primeiro caractere, não até a âncora", async () => {
		const editor = await mount("Ana {600}Souza{/} Lima", {
			baseWeight: 300,
			weights: [300, 400, 600, 700],
		});
		const span = editor.querySelector<HTMLElement>("span")!;
		const range = document.createRange();
		// O Firefox ancora o duplo clique no fim do nó anterior, onde não há
		// nada selecionado; a palavra é que está selecionada.
		range.setStart(span.previousSibling!, 4);
		range.setEnd(span.firstChild!, 5);
		window.getSelection()?.removeAllRanges();
		window.getSelection()?.addRange(range);
		await expect
			.poll(() => overlays().picker.textContent)
			.toContain("600 · SemiBold");
	});
});
