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
	chip.contentEditable = "false";
	chip.dataset.placeholder = key;
	chip.title = `{{${key}}} — ${label}`;
	chip.textContent = label;
	chip.setAttribute(
		"style",
		`display:inline-block;white-space:nowrap;border-radius:4px;padding:0 4px;font-weight:600;font-size:0.95em;background:${style.background};color:${style.color};border:${style.border};`,
	);
	return chip;
}

function isInvisibleText(node: Node): boolean {
	return (
		node.nodeType === Node.TEXT_NODE &&
		/^\u200B*$/.test(node.textContent ?? "")
	);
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
