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
