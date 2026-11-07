/** Classes compartilhadas pelos botões de estilo dos editores de texto. */
export function editorStyleButtonClass(active: boolean, base: string): string {
	if (!active) return base;
	return `${base} bg-primary/15 text-primary ring-1 ring-primary/30 hover:bg-primary/20 hover:text-primary`;
}
