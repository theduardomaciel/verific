/**
 * Peso por trecho na área editável.
 *
 * O `execCommand` do navegador não tem comando de peso, então o trecho é
 * envolvido num `<span style="font-weight: 600">` — que é exatamente o que o
 * serializador lê para gravar `{600}…{/}` (ou `**`, no degrau de ênfase).
 *
 * Qualquer `<b>`/`<strong>` que já estivesse dentro do trecho sai junto: com as
 * duas marcações o texto carregaria um `**` que o peso sobrepõe, e o
 * organizador veria negrito ligado num trecho que imprime outro peso.
 */

/**
 * Range da seleção viva, se ela estiver dentro do editor.
 *
 * Os editores guardam um range para quando o foco sai (clique no painel), mas
 * ele envelhece: seleção feita pelo teclado não passa por `mouseup`, e aplicar
 * peso num range velho muda o seletor sem mudar o texto. A seleção viva é a
 * fonte da verdade; o guardado é só a rede de segurança.
 */
export function liveRangeIn(editor: HTMLElement | null): Range | null {
	const selection = window.getSelection();
	if (!editor || !selection || selection.rangeCount === 0) return null;
	const range = selection.getRangeAt(0);
	if (!editor.contains(range.commonAncestorContainer)) return null;
	return range;
}

/** Degrau de ênfase do bloco — a mesma conta do `resolveRunWeight` para `**`. */
export function emphasisFor(baseWeight: number): number {
	return Math.max(700, Math.min(900, baseWeight + 300));
}

function isInvisible(node: Node): boolean {
	return (
		node.nodeType === Node.TEXT_NODE && /^​*$/.test(node.textContent ?? "")
	);
}

/**
 * Envolve a seleção num span com o peso pedido e reseleciona o trecho.
 *
 * Peso igual ao do bloco não ganha invólucro: o trecho volta a herdar, que é o
 * que o serializador grava como "sem marcador". Sem isso sobrava um
 * `<span style="font-weight: 400">` invisível para sempre no texto.
 */
export function applyWeightToRange(
	range: Range,
	weight: number,
	baseWeight: number,
): void {
	const span = document.createElement("span");
	span.style.fontWeight = String(weight);
	span.appendChild(range.extractContents());
	range.insertNode(span);

	for (const bold of Array.from(span.querySelectorAll("b, strong"))) {
		bold.replaceWith(...Array.from(bold.childNodes));
	}

	// Trocar o peso de um trecho já envolvido deixaria um peso por fora que
	// vence na impressão (o externo é que resolve o run). Se o invólucro de
	// cima só contém este trecho, ele sai de cena.
	for (let parent = span.parentElement; parent?.style.fontWeight;) {
		const meaningful = Array.from(parent.childNodes).filter(
			(node) => !isInvisible(node),
		);
		if (meaningful.length !== 1) break;
		parent.replaceWith(span);
		parent = span.parentElement;
	}

	if (weight === baseWeight) {
		const children = Array.from(span.childNodes);
		if (children.length > 0) {
			const around = document.createRange();
			around.setStartBefore(children[0]!);
			around.setEndAfter(children[children.length - 1]!);
			span.replaceWith(...children);
			const live = window.getSelection();
			live?.removeAllRanges();
			live?.addRange(around);
		}
		return;
	}

	const selection = window.getSelection();
	if (!selection) return;
	selection.removeAllRanges();
	const applied = document.createRange();
	applied.selectNodeContents(span);
	selection.addRange(applied);
}
