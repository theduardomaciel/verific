/** Cor estável do chip de um campo, derivada da própria chave. */
export function hueFor(key: string): number {
	let hash = 0;
	for (let index = 0; index < key.length; index++) {
		hash = (hash * 31 + key.charCodeAt(index)) % 360;
	}
	return hash;
}

export function placeholderChipStyle(key: string) {
	const hue = hueFor(key);
	return {
		background: `hsl(${hue} 85% 91%)`,
		color: `hsl(${hue} 65% 28%)`,
		border: `1px solid hsl(${hue} 70% 78%)`,
	};
}

/** Cria o chip não editável usado dentro dos editores contenteditable. */
export function createPlaceholderChip(
	key: string,
	label: string,
): HTMLSpanElement {
	const style = placeholderChipStyle(key);
	const chip = document.createElement("span");
	chip.className = "placeholder-chip";
	chip.contentEditable = "false";
	chip.dataset.placeholder = key;
	chip.title = `{{${key}}} — ${label}`;
	chip.textContent = label;
	chip.setAttribute(
		"style",
		`display:inline-block;white-space:nowrap;border-radius:4px;padding:0 4px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:0.95em;user-select:none;background:${style.background};color:${style.color};border:${style.border};`,
	);
	return chip;
}

function isInvisibleText(node: Node): boolean {
	return (
		node.nodeType === Node.TEXT_NODE &&
		/^\u200B*$/.test(node.textContent ?? "")
	);
}

/** Chip que contém (ou é ancestral de) o nó informado. */
export function chipFromNode(node: Node | null): HTMLElement | null {
	const element =
		node instanceof Element ? node : (node?.parentElement ?? null);
	return element?.closest("[data-placeholder]") as HTMLElement | null;
}

/** Chip sob o caret (somente quando o caret está dentro do chip). */
export function chipAtCaret(): HTMLElement | null {
	const selection = window.getSelection();
	if (!selection || selection.rangeCount === 0) return null;
	const range = selection.getRangeAt(0);
	if (!range.collapsed) return null;
	return chipFromNode(range.startContainer);
}

/**
 * Move o caret para depois do chip. Como o chip é atômico, o usuário nunca
 * edita parte do placeholder — só pode selecioná-lo inteiro.
 */
export function placeCaretAfterChip(chip: HTMLElement): void {
	placeCaretAfterNode(chip);
}

/** Move o caret para antes do chip (navegação com seta). */
export function placeCaretBeforeChip(chip: HTMLElement): void {
	const parent = chip.parentNode;
	if (!parent) return;
	const index = Array.prototype.indexOf.call(parent.childNodes, chip);
	const range = document.createRange();
	range.setStart(parent, index);
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/** Marca visualmente o chip como uma caixa selecionada. */
function markPlaceholderChip(chip: HTMLElement, selected: boolean): void {
	if (selected) {
		chip.setAttribute("data-chip-selected", "true");
		chip.style.outline = "2px solid #2563eb";
		chip.style.outlineOffset = "1px";
		chip.style.boxShadow = "0 0 0 2px rgba(37,99,235,0.18)";
	} else {
		chip.removeAttribute("data-chip-selected");
		chip.style.outline = "";
		chip.style.outlineOffset = "";
		chip.style.boxShadow = "";
	}
}

/** Seleciona o chip inteiro (clique/duplo clique) e mostra a caixa. */
export function selectPlaceholderChip(chip: HTMLElement): void {
	chip.ownerDocument
		.querySelectorAll<HTMLElement>("[data-placeholder]")
		.forEach((other) => {
			if (other !== chip) markPlaceholderChip(other, false);
		});
	markPlaceholderChip(chip, true);
	const range = document.createRange();
	range.selectNode(chip);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/** Mantém o destaque visual alinhado com a seleção atual do editor. */
export function syncPlaceholderChipSelection(editor: HTMLElement): void {
	const selected = new Set(selectedPlaceholderChips(editor));
	editor
		.querySelectorAll<HTMLElement>("[data-placeholder]")
		.forEach((chip) => {
			markPlaceholderChip(chip, selected.has(chip));
		});
}

/** Se o caret caiu dentro do chip, seleciona o chip inteiro. */
export function selectChipAtCaret(): boolean {
	const chip = chipAtCaret();
	if (!chip) return false;
	selectPlaceholderChip(chip);
	return true;
}

/** Remove o chip e deixa o caret no lugar onde ele estava. */
export function removePlaceholderChip(chip: HTMLElement): void {
	const parent = chip.parentNode;
	if (!parent) return;
	const index = Array.prototype.indexOf.call(parent.childNodes, chip);
	chip.remove();
	const range = document.createRange();
	range.setStart(parent, Math.min(index, parent.childNodes.length));
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

/**
 * Sai do chip inserindo um espaço depois dele. Usado quando o caret ficou
 * dentro do placeholder e o usuário digita espaço.
 */
export function insertSpaceAfterChip(chip: HTMLElement): boolean {
	const parent = chip.parentNode;
	if (!parent) return false;
	const space = document.createTextNode(" ");
	const next = chip.nextSibling;
	if (next) parent.insertBefore(space, next);
	else parent.appendChild(space);
	const range = document.createRange();
	range.setStart(space, 1);
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
	return true;
}

export type PlaceholderStyleCommand =
	| "bold"
	| "italic"
	| "underline"
	| "strikeThrough";

const STYLE_TAGS: Record<PlaceholderStyleCommand, readonly string[]> = {
	bold: ["B", "STRONG"],
	italic: ["I", "EM"],
	underline: ["U", "INS"],
	strikeThrough: ["S", "STRIKE", "DEL"],
};

const STYLE_TAG: Record<PlaceholderStyleCommand, string> = {
	bold: "b",
	italic: "i",
	underline: "u",
	strikeThrough: "s",
};

function placeCaretAfterNode(node: Node): void {
	const parent = node.parentNode;
	if (!parent) return;
	const index = Array.prototype.indexOf.call(parent.childNodes, node);
	const range = document.createRange();
	range.setStart(parent, Math.min(index + 1, parent.childNodes.length));
	range.collapse(true);
	const selection = window.getSelection();
	selection?.removeAllRanges();
	selection?.addRange(range);
}

function styleWrapper(
	chip: HTMLElement,
	editor: HTMLElement,
	tags: readonly string[],
): HTMLElement | null {
	for (
		let node = chip.parentElement;
		node && node !== editor;
		node = node.parentElement
	) {
		if (tags.includes(node.tagName)) return node;
	}
	return null;
}

/** Chips efetivamente selecionados (caret dentro ou seleção só de chips). */
export function selectedPlaceholderChips(editor: HTMLElement): HTMLElement[] {
	const selection = window.getSelection();
	if (!selection || selection.rangeCount === 0) return [];
	const range = selection.getRangeAt(0);
	const direct =
		chipFromNode(range.startContainer) ?? chipFromNode(range.endContainer);
	if (direct && editor.contains(direct)) return [direct];
	if (range.collapsed) return [];
	const chips = Array.from(
		editor.querySelectorAll<HTMLElement>("[data-placeholder]"),
	).filter((chip) => range.intersectsNode(chip));
	if (chips.length === 0) return [];
	const selectedText = selection.toString().replace(/\s+/g, " ").trim();
	const chipsText = chips
		.map((chip) => chip.textContent ?? "")
		.join(" ")
		.replace(/\s+/g, " ")
		.trim();
	return !selectedText || selectedText === chipsText ? chips : [];
}

/**
 * Aplica/remove negrito, itálico, sublinhado ou riscado em chips de
 * placeholder. O serializador já entende os wrappers (`<b>`, `<i>`, ...) e
 * transforma em marcadores ao redor de `{{campo}}`.
 */
export function togglePlaceholderStyle(
	editor: HTMLElement,
	command: PlaceholderStyleCommand,
): boolean {
	const chips = selectedPlaceholderChips(editor);
	if (chips.length === 0) return false;
	const tags = STYLE_TAGS[command];
	const tag = STYLE_TAG[command];
	for (const chip of chips) {
		const wrapper = styleWrapper(chip, editor, tags);
		if (wrapper) {
			const meaningful = Array.from(wrapper.childNodes).filter(
				(node) => !isInvisibleText(node),
			);
			if (meaningful.length === 1 && meaningful[0] === chip) {
				wrapper.replaceWith(chip);
			} else {
				wrapper.after(chip);
				if (wrapper.childNodes.length === 0) wrapper.remove();
			}
		} else {
			const next = document.createElement(tag);
			chip.before(next);
			next.appendChild(chip);
		}
	}
	const last = chips[chips.length - 1];
	if (last) selectPlaceholderChip(last);
	return true;
}

/**
 * Encontra o chip imediatamente antes/depois do caret, pulando os textos
 * invisíveis (`\u200B`) usados como âncora. Sem isso, um campo seguido do
 * âncora não é removido com Backspace.
 */
export function findAdjacentChip(
	container: Node,
	offset: number,
	direction: "back" | "forward",
): HTMLElement | null {
	let candidate: Node | null = null;
	if (container.nodeType === Node.TEXT_NODE) {
		const text = container.textContent ?? "";
		const onlyInvisible = /^\u200B*$/.test(text);
		if (
			direction === "back" &&
			(offset === 0 || (offset === text.length && onlyInvisible))
		) {
			candidate = container.previousSibling;
		}
		if (
			direction === "forward" &&
			(offset === text.length || (offset === 0 && onlyInvisible))
		) {
			candidate = container.nextSibling;
		}
	} else {
		const children = container.childNodes;
		candidate =
			direction === "back"
				? (children[offset - 1] ?? null)
				: (children[offset] ?? null);
	}

	while (candidate) {
		if (
			candidate instanceof HTMLElement &&
			candidate.hasAttribute("data-placeholder")
		) {
			return candidate;
		}
		if (!isInvisibleText(candidate)) return null;
		candidate =
			direction === "back"
				? candidate.previousSibling
				: candidate.nextSibling;
	}
	return null;
}
