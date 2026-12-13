"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
	Bold,
	Eye,
	Italic,
	Pencil,
	Strikethrough,
	Underline,
} from "lucide-react";

import { resolveRunWeight } from "@verific/api/certificates/text-layout";

import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

import { weightLabel } from "@/lib/fonts/weight-labels";
import { cn } from "@/lib/utils";

import { editorStyleButtonClass } from "./editor-style-button";
import { applyWeightToRange, emphasisFor, liveRangeIn } from "./editor-weight";
import {
	chipFromNode,
	createPlaceholderChip,
	findAdjacentChip,
	insertSpaceAfterChip,
	selectChipAtCaret,
	placeCaretAfterChip,
	placeCaretBeforeChip,
	placeholderChipStyle,
	removePlaceholderChip,
	selectPlaceholderChip,
	selectedPlaceholderChips,
	syncPlaceholderChipSelection,
	togglePlaceholderStyle,
} from "./placeholder-chip";
import {
	filterPlaceholders,
	findSuggestionMatch,
	PlaceholderSuggestions,
	type PlaceholderOption,
} from "./placeholder-suggestions";

export type { PlaceholderOption };

interface SuggestionState {
	query: string;
	trigger: "/" | "{{";
	index: number;
}

interface RichTextEditorProps {
	value: string;
	onChange: (value: string, options?: { historyBoundary?: boolean }) => void;
	placeholders: PlaceholderOption[];
	/** `tabs`: alterna edição/prévia; `inline`: mostra as duas; `none`: só edição. */
	previewMode?: "tabs" | "inline" | "none";
	placeholder?: string;
	minHeightClassName?: string;
	className?: string;
	readOnly?: boolean;
	/**
	 * Pesos que a família do bloco embarca. O controle de peso só aparece
	 * quando há escolha: uma família de face única não tem o que oferecer.
	 */
	weights?: readonly number[];
	/** Peso do bloco: base do `**` relativo e do marcador que se grava. */
	baseWeight?: number;
	/**
	 * Família do bloco. A área editável usa a MESMA família do certificado,
	 * senão todo peso é desenhado na fonte da interface e 400 e 600 ficam
	 * idênticos — quem escolhe não vê o que escolheu.
	 */
	family?: string;
}

/* -------------------------------------------------------------------------- */
/* Chips                                                                      */
/* -------------------------------------------------------------------------- */

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}

const INLINE_PATTERN =
	/(\*\*[\s\S]*?\*\*|\^\^[\s\S]*?\^\^|__[\s\S]*?__|~~[\s\S]*?~~|\{\d{2,3}\}[\s\S]*?\{\/\}|\{\{\s*[a-z0-9_:]+\s*\}\})/gi;

/** `{600}texto{/}` já partido em peso e conteúdo. */
function weightToken(part: string): { weight: number; inner: string } | null {
	const match = /^\{(\d{2,3})\}([\s\S]*)\{\/\}$/.exec(part);
	if (!match?.[1]) return null;
	return { weight: Number(match[1]), inner: match[2] ?? "" };
}

/** Renderiza uma linha com marcações inline e chips de placeholder. */
function renderInlineHtml(text: string, labels: Map<string, string>): string {
	let html = "";
	const parts = text.split(INLINE_PATTERN);
	for (const part of parts) {
		if (!part) continue;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
			html += `<b>${renderInlineHtml(part.slice(2, -2), labels)}</b>`;
			continue;
		}
		if (part.startsWith("^^") && part.endsWith("^^") && part.length > 4) {
			html += `<i>${renderInlineHtml(part.slice(2, -2), labels)}</i>`;
			continue;
		}
		if (part.startsWith("__") && part.endsWith("__") && part.length > 4) {
			html += `<u>${renderInlineHtml(part.slice(2, -2), labels)}</u>`;
			continue;
		}
		if (part.startsWith("~~") && part.endsWith("~~") && part.length > 4) {
			html += `<s>${renderInlineHtml(part.slice(2, -2), labels)}</s>`;
			continue;
		}
		const weighted = weightToken(part);
		if (weighted) {
			// O peso vai como estilo inline porque o serializador lê
			// `style.fontWeight` de volta para remontar o token.
			html += `<span style="font-weight:${weighted.weight}">${renderInlineHtml(
				weighted.inner,
				labels,
			)}</span>`;
			continue;
		}
		const placeholder = /^\{\{\s*([a-z0-9_:]+)\s*\}\}$/i.exec(part);
		if (placeholder?.[1]) {
			const key = placeholder[1].toLowerCase();
			const label = labels.get(key) ?? key;
			const style = placeholderChipStyle(key);
			// O \u200B depois do chip é o ponto de caret: sem ele, um campo
			// no fim do texto não aceita digitação/Backspace nem seleção.
			html += `<span class="placeholder-chip" contenteditable="false" data-placeholder="${escapeHtml(
				key,
			)}" title="{{${escapeHtml(key)}}} — ${escapeHtml(label)}" style="display:inline-block;white-space:nowrap;border-radius:4px;padding:0 4px;font-size:0.95em;user-select:none;background:${style.background};color:${style.color};border:${style.border};">${escapeHtml(label)}</span>\u200B`;
			continue;
		}
		html += escapeHtml(part);
	}
	return html;
}

/**
 * Mesma normalização de espaços do preview/PDF, mas sem resolver os
 * placeholders — eles continuam como `{{campo}}` para virar chips.
 */
export function normalizeEditorText(value: string): string {
	return value
		.split("\n")
		.map((line) => line.replace(/[\t\f\v ]+/g, " ").trim())
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export function valueToHtml(
	value: string,
	labels: Map<string, string>,
): string {
	return value
		.split("\n")
		.map((line) => renderInlineHtml(line, labels))
		.join("<br>");
}

/* -------------------------------------------------------------------------- */
/* Serialização do DOM                                                        */
/* -------------------------------------------------------------------------- */

interface InlineStyles {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
	/** Peso explícito de um `<span style="font-weight: 600">`. */
	weight?: number;
}

const NO_STYLES: InlineStyles = {
	bold: false,
	italic: false,
	underline: false,
	strike: false,
};

/**
 * Resolve os estilos efetivos de um elemento. O importante é que um estilo
 * explícito no descendente possa **desligar** o herdado — é assim que o
 * browser representa "desnegritar" um trecho dentro de `<strong>`
 * (`<span style="font-weight: normal">`).
 */
function resolveStyles(
	node: HTMLElement,
	inherited: InlineStyles,
): InlineStyles {
	let { bold, italic, underline, strike, weight } = inherited;
	const tag = node.tagName;
	if (tag === "STRONG" || tag === "B") bold = true;
	if (tag === "EM" || tag === "I") italic = true;
	if (tag === "U" || tag === "INS") underline = true;
	if (tag === "S" || tag === "STRIKE" || tag === "DEL") strike = true;

	const explicitWeight = Number.parseInt(node.style.fontWeight, 10);
	if (Number.isFinite(explicitWeight)) {
		// Peso e negrito são coisas diferentes: `600` descreve a face, não o
		// `**`. Derivar o botão de negrito do número travava o botão — ele
		// aparecia ativo e clicar não tinha o que desligar.
		weight = explicitWeight;
	} else {
		const fontWeight = node.style.fontWeight.toLowerCase();
		if (fontWeight === "bold" || fontWeight === "bolder") bold = true;
		else if (fontWeight === "normal" || fontWeight === "lighter") {
			bold = false;
			weight = undefined;
		}
	}

	const fontStyle = node.style.fontStyle.toLowerCase();
	if (fontStyle === "italic" || fontStyle === "oblique") italic = true;
	else if (fontStyle === "normal") italic = false;

	const decoration =
		`${node.style.textDecorationLine} ${node.style.textDecoration}`.toLowerCase();
	if (decoration.includes("underline")) underline = true;
	if (decoration.includes("line-through")) strike = true;
	if (decoration.includes("none")) {
		underline = false;
		strike = false;
	}

	return { bold, italic, underline, strike, weight };
}

/**
 * Marcador do peso: `**` quando o trecho é o degrau de ênfase do bloco (o que
 * todo modelo salvo antes dos tokens já significa) e `{600}` só quando o
 * organizador pediu um peso que o `**` não alcança. Sem isso, "desnegritar"
 * dentro de um bloco viraria um peso absoluto e mudaria o que já está salvo.
 */
function weightMarker(styles: InlineStyles, baseWeight: number): string | null {
	if (styles.weight === undefined) return styles.bold ? "**" : null;
	if (styles.weight === baseWeight) return null;
	const emphasis = Math.max(700, Math.min(900, baseWeight + 300));
	return styles.weight === emphasis ? "**" : `{${styles.weight}}`;
}

function applyMarkers(
	text: string,
	styles: InlineStyles,
	baseWeight: number,
): string {
	if (!text) return "";
	let output = text;
	const marker = weightMarker(styles, baseWeight);
	if (marker === "**") output = `**${output}**`;
	else if (marker) output = `${marker}${output}{/}`;
	if (styles.italic) output = `^^${output}^^`;
	if (styles.underline) output = `__${output}__`;
	if (styles.strike) output = `~~${output}~~`;
	return output;
}

function serializeNode(
	node: Node,
	inherited: InlineStyles,
	baseWeight: number,
): string {
	if (node.nodeType === Node.TEXT_NODE) {
		const text = (node.textContent ?? "")
			.replace(/\u200B/g, "")
			.replace(/\u00A0/g, " ");
		return applyMarkers(text, inherited, baseWeight);
	}
	if (!(node instanceof HTMLElement)) {
		return Array.from(node.childNodes)
			.map((child) => serializeNode(child, inherited, baseWeight))
			.join("");
	}
	if (node.hasAttribute("data-placeholder")) {
		return applyMarkers(
			`{{${node.getAttribute("data-placeholder") ?? ""}}}`,
			inherited,
			baseWeight,
		);
	}
	if (node.tagName === "BR") return "\n";
	const styles = resolveStyles(node, inherited);
	const children = Array.from(node.childNodes)
		.map((child) => serializeNode(child, styles, baseWeight))
		.join("");
	if (node.tagName === "DIV" || node.tagName === "P") {
		return `\n${children}`;
	}
	return children;
}

export function serializeEditor(
	root: HTMLElement,
	options?: { baseWeight?: number },
): string {
	const baseWeight = options?.baseWeight ?? 400;
	return Array.from(root.childNodes)
		.map((node) => serializeNode(node, NO_STYLES, baseWeight))
		.join("")
		.replace(/\n{3,}/g, "\n\n")
		.replace(/^\n+/, "")
		.replace(/\n+$/, "");
}

export interface RichTextStyleState {
	/** Negrito de marcação (`<b>`, `**`); não é derivado do peso. */
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
	/**
	 * Peso efetivo do trecho, já resolvido: é o que o certificado imprime e
	 * o que o seletor mostra.
	 */
	weight?: number;
}

export const EMPTY_RICH_TEXT_STYLE: RichTextStyleState = {
	bold: false,
	italic: false,
	underline: false,
	strike: false,
};

function resolveStylesAtNode(
	editor: HTMLElement,
	target: HTMLElement,
): InlineStyles {
	const path: HTMLElement[] = [];
	let node: HTMLElement | null = target;
	while (node && node !== editor) {
		path.unshift(node);
		node = node.parentElement;
	}
	let styles = NO_STYLES;
	for (const element of path) {
		styles = resolveStyles(element, styles);
	}
	return styles;
}

/**
 * Trecho que a seleção cobre de verdade.
 *
 * A âncora da seleção não diz onde o texto selecionado começa: o navegador pode
 * ancorar no fim do nó anterior (o Firefox faz isso no duplo clique) ou num
 * limite de linha, onde não há nenhum caractere selecionado. Ler a âncora
 * devolvia o peso do bloco num trecho em negrito; o que vale é o primeiro
 * caractere que a seleção pega.
 */
function runElementAt(range: Range, editor: HTMLElement): HTMLElement | null {
	const walker = editor.ownerDocument.createTreeWalker(
		editor,
		NodeFilter.SHOW_TEXT,
	);
	while (walker.nextNode()) {
		const node = walker.currentNode as Text;
		if (!range.intersectsNode(node)) continue;
		const length = (node.textContent ?? "").length;
		const from = node === range.startContainer ? range.startOffset : 0;
		const to = node === range.endContainer ? range.endOffset : length;
		if (to > from) return node.parentElement;
	}
	return null;
}

/**
 * Elemento do trecho numa posição sem texto selecionado (caret solto, ou
 * seleção que começa e termina em limites).
 *
 * O navegador ancora no elemento pai com um deslocamento entre filhos; ler os
 * estilos desse pai devolveria o peso do bloco. A posição vale pelo conteúdo
 * anterior, que é o que continuaria a ser digitado.
 */
function runElementAtPosition(
	container: Node,
	offset: number,
): HTMLElement | null {
	if (!(container instanceof HTMLElement)) {
		return container.parentElement ?? null;
	}
	const children = Array.from(container.childNodes);
	for (const candidate of [children[offset - 1], children[offset]]) {
		const element = deepestAt(candidate);
		if (element) return element;
	}
	return container;
}

/** Desce até o elemento dono do primeiro texto, ignorando quebras de linha. */
function deepestAt(node: Node | undefined): HTMLElement | null {
	let current = node ?? null;
	while (current) {
		if (current.nodeType === Node.TEXT_NODE) {
			return current.parentElement;
		}
		if (current.nodeName === "BR") return null;
		const child: Node | null = current.firstChild;
		if (!child) {
			return current instanceof HTMLElement ? current : null;
		}
		current = child;
	}
	return null;
}

/** Estilos ativos na seleção atual (chip ou texto), para a toolbar. */
export function readRichTextStyleState(
	editor: HTMLElement,
	baseWeight = 400,
): RichTextStyleState {
	const selection = window.getSelection();
	if (!selection || selection.rangeCount === 0) return EMPTY_RICH_TEXT_STYLE;
	const range = selection.getRangeAt(0);
	if (!editor.contains(range.commonAncestorContainer)) {
		return EMPTY_RICH_TEXT_STYLE;
	}
	const chips = selectedPlaceholderChips(editor);
	const target =
		chips[0] ??
		runElementAt(range, editor) ??
		runElementAtPosition(range.startContainer, range.startOffset);
	if (!target || !editor.contains(target)) return EMPTY_RICH_TEXT_STYLE;
	const styles = resolveStylesAtNode(editor, target);
	return {
		bold: styles.bold,
		italic: styles.italic,
		underline: styles.underline,
		strike: styles.strike,
		weight: resolveRunWeight(styles, baseWeight),
	};
}

/* -------------------------------------------------------------------------- */
/* Prévia                                                                     */
/* -------------------------------------------------------------------------- */

function PreviewInline({
	text,
	labels,
}: {
	text: string;
	labels: Map<string, string>;
}) {
	const nodes: React.ReactNode[] = [];
	const parts = text.split(INLINE_PATTERN);
	parts.forEach((part, index) => {
		if (!part) return;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
			nodes.push(
				<strong key={index}>
					<PreviewInline text={part.slice(2, -2)} labels={labels} />
				</strong>,
			);
			return;
		}
		if (part.startsWith("^^") && part.endsWith("^^") && part.length > 4) {
			nodes.push(
				<em key={index}>
					<PreviewInline text={part.slice(2, -2)} labels={labels} />
				</em>,
			);
			return;
		}
		if (part.startsWith("__") && part.endsWith("__") && part.length > 4) {
			nodes.push(
				<u key={index}>
					<PreviewInline text={part.slice(2, -2)} labels={labels} />
				</u>,
			);
			return;
		}
		if (part.startsWith("~~") && part.endsWith("~~") && part.length > 4) {
			nodes.push(
				<s key={index}>
					<PreviewInline text={part.slice(2, -2)} labels={labels} />
				</s>,
			);
			return;
		}
		const weighted = weightToken(part);
		if (weighted) {
			nodes.push(
				<span key={index} style={{ fontWeight: weighted.weight }}>
					<PreviewInline text={weighted.inner} labels={labels} />
				</span>,
			);
			return;
		}
		const placeholder = /^\{\{\s*([a-z0-9_:]+)\s*\}\}$/i.exec(part);
		if (placeholder?.[1]) {
			const key = placeholder[1].toLowerCase();
			const style = placeholderChipStyle(key);
			nodes.push(
				<span
					key={index}
					className="mx-0.5 inline-block rounded px-1 text-[0.9em]"
					style={style}
					title={`{{${key}}}`}
				>
					{labels.get(key) ?? key}
				</span>,
			);
			return;
		}
		nodes.push(<span key={index}>{part}</span>);
	});
	return <>{nodes}</>;
}

function RichPreview({
	value,
	labels,
}: {
	value: string;
	labels: Map<string, string>;
}) {
	const lines = value.split("\n");
	return (
		<div className="bg-muted/30 min-h-24 rounded-md border p-3 text-sm whitespace-pre-wrap">
			{value.trim() ? (
				lines.map((line, index) => (
					<span key={index}>
						<PreviewInline text={line} labels={labels} />
						{index < lines.length - 1 ? "\n" : null}
					</span>
				))
			) : (
				<span className="text-muted-foreground">
					Nada para visualizar ainda.
				</span>
			)}
		</div>
	);
}

/* -------------------------------------------------------------------------- */
/* Editor                                                                     */
/* -------------------------------------------------------------------------- */

export function RichTextEditor({
	value,
	onChange,
	placeholders,
	previewMode = "tabs",
	placeholder,
	minHeightClassName = "min-h-24",
	className,
	readOnly = false,
	weights = [],
	baseWeight = 400,
	family,
}: RichTextEditorProps) {
	const editorRef = useRef<HTMLDivElement | null>(null);
	const lastValueRef = useRef(value);
	const savedRangeRef = useRef<Range | null>(null);
	const dismissedSuggestionsRef = useRef(false);
	const lastChipCountRef = useRef(0);
	const [mode, setMode] = useState<"edit" | "preview">("edit");
	const [suggestions, setSuggestions] = useState<SuggestionState | null>(
		null,
	);
	const [activeStyles, setActiveStyles] = useState(EMPTY_RICH_TEXT_STYLE);

	const syncStyleState = useCallback(() => {
		const editor = editorRef.current;
		if (!editor) return;
		const next = readRichTextStyleState(editor, baseWeight);
		setActiveStyles((current) =>
			current.bold === next.bold &&
			current.italic === next.italic &&
			current.underline === next.underline &&
			current.strike === next.strike &&
			current.weight === next.weight
				? current
				: next,
		);
	}, [baseWeight]);

	// O chip é atômico: se o navegador colocar o caret dentro dele, move para
	// depois do chip. A seleção do chip inteiro (duplo clique) é preservada.
	useEffect(() => {
		if (readOnly) return;
		const onSelectionChange = () => {
			const editor = editorRef.current;
			if (!editor) return;
			const selection = window.getSelection();
			if (!selection || selection.rangeCount === 0) return;
			if (!editor.contains(selection.anchorNode)) return;
			selectChipAtCaret();
			syncPlaceholderChipSelection(editor);
			syncStyleState();
		};
		document.addEventListener("selectionchange", onSelectionChange);
		return () =>
			document.removeEventListener("selectionchange", onSelectionChange);
	}, [readOnly, syncStyleState]);
	const labels = useMemo(
		() =>
			new Map(
				placeholders.map((item) => [
					item.key.toLowerCase(),
					item.label,
				]),
			),
		[placeholders],
	);
	const html = useMemo(() => valueToHtml(value, labels), [value, labels]);

	// Sincroniza apenas quando o valor muda por fora (undo, reset, etc.),
	// para não reposicionar o caret a cada tecla.
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		if (value === lastValueRef.current) return;
		lastValueRef.current = value;
		editor.innerHTML = html;
		lastChipCountRef.current =
			editor.querySelectorAll("[data-placeholder]").length;
	}, [value, html]);

	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		if (!editor.innerHTML && value) {
			editor.innerHTML = valueToHtml(value, labels);
			lastChipCountRef.current =
				editor.querySelectorAll("[data-placeholder]").length;
		}
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- only on mount/labels change
	}, [labels]);

	const emitChange = useCallback(
		(historyBoundary = false) => {
			const editor = editorRef.current;
			if (!editor) return;
			lastChipCountRef.current =
				editor.querySelectorAll("[data-placeholder]").length;
			const next = serializeEditor(editor, { baseWeight });
			if (next === lastValueRef.current) return;
			lastValueRef.current = next;
			onChange(next, { historyBoundary });
		},
		[onChange, baseWeight],
	);

	const saveRange = useCallback(() => {
		const selection = window.getSelection();
		const editor = editorRef.current;
		if (!selection || selection.rangeCount === 0 || !editor) return;
		const range = selection.getRangeAt(0);
		if (editor.contains(range.commonAncestorContainer)) {
			savedRangeRef.current = range.cloneRange();
		}
	}, []);

	const restoreRange = useCallback(() => {
		const range = savedRangeRef.current;
		if (!range) return false;
		const selection = window.getSelection();
		if (!selection) return false;
		try {
			selection.removeAllRanges();
			selection.addRange(range);
			return true;
		} catch {
			// O DOM mudou desde que o range foi salvo (ex.: undo externo).
			return false;
		}
	}, []);

	const focusEditorEnd = useCallback(() => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		selection?.removeAllRanges();
		selection?.addRange(range);
	}, []);

	const insertText = (text: string) => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) focusEditorEnd();
		document.execCommand("insertText", false, text);
		emitChange(true);
		saveRange();
	};

	const insertPlaceholder = (key: string) => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) focusEditorEnd();
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return;
		const range = selection.getRangeAt(0);
		range.deleteContents();
		const chip = createPlaceholderChip(
			key,
			labels.get(key.toLowerCase()) ?? key,
		);
		const tail = document.createTextNode("\u200B");
		range.insertNode(chip);
		chip.after(tail);
		const after = document.createRange();
		after.setStart(tail, tail.length);
		after.collapse(true);
		selection.removeAllRanges();
		selection.addRange(after);
		savedRangeRef.current = after.cloneRange();
		emitChange(true);
	};

	const toggleStyle = (command: "italic" | "underline" | "strikeThrough") => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) focusEditorEnd();
		if (togglePlaceholderStyle(editor, command)) {
			emitChange(true);
			saveRange();
			syncStyleState();
			return;
		}
		// `styleWithCSS=false` produz <b>/<i>/<u>/<strike> (o serializador
		// entende essas tags) em vez de styles inline, que não sobreviveriam
		// ao snapshot.
		document.execCommand("styleWithCSS", false, "false");
		document.execCommand(command, false);
		emitChange(true);
		saveRange();
		syncStyleState();
	};

	/**
	 * Pesos oferecidos pela família, sem repetição e em ordem. O peso efetivo
	 * entra na lista mesmo quando a família não o embarca, senão o seletor
	 * ficaria sem item para mostrar num trecho antigo.
	 */
	const effectiveWeight = activeStyles.weight ?? baseWeight;
	const emphasisWeight = emphasisFor(baseWeight);
	const canEmphasize = emphasisWeight > baseWeight;
	// Só o degrau de ênfase conta como negrito: um `{600}` é "mais pesado que
	// o bloco", mas não é o botão de negrito — se fosse, o botão nasceria ativo
	// e o clique seguinte não teria o que desligar.
	const emphasized =
		effectiveWeight === emphasisWeight && emphasisWeight > baseWeight;
	const weightOptions = useMemo(
		() => [...new Set([...weights, effectiveWeight])].sort((a, b) => a - b),
		[weights, effectiveWeight],
	);

	/**
	 * Aplica peso ao trecho selecionado.
	 *
	 * `execCommand` não tem comando de peso, então o trecho é envolvido num
	 * `<span style="font-weight: 600">` — exatamente o que o serializador lê
	 * de volta para gravar `{600}…{/}` (ou `**`, no degrau de ênfase). O peso
	 * é a única fonte de verdade, então qualquer `<b>`/`<strong>` dentro do
	 * trecho sai: com as duas marcações, a mais forte venceria na impressão
	 * sem o organizador ver.
	 */
	/**
	 * Seleção em que o peso incide: a viva quando o editor tem foco, senão o
	 * range guardado (o clique no painel tira o foco sem desfazer a seleção).
	 */
	const rangeForEditing = (): Range | null => {
		const editor = editorRef.current;
		if (!editor) return null;
		editor.focus();
		const live = liveRangeIn(editor);
		if (live) return live;
		if (!restoreRange()) return null;
		return liveRangeIn(editor);
	};

	const applyWeight = (next: number) => {
		const range = rangeForEditing();
		if (!range || range.collapsed) return;
		try {
			applyWeightToRange(range, next, baseWeight);
		} catch {
			return;
		}
		emitChange(true);
		saveRange();
		syncStyleState();
	};

	/**
	 * Negrito é o degrau de ênfase do peso, não um segundo mecanismo: o botão
	 * grava o mesmo token que o seletor, e é por isso que o seletor acompanha
	 * o Ctrl+B. Num bloco sem degrau acima (peso 900) não há o que aplicar.
	 */
	const toggleBold = () => {
		const editor = editorRef.current;
		if (!editor || readOnly) return;
		const range = rangeForEditing();
		if (!range || range.collapsed) return;
		const current = readRichTextStyleState(editor, baseWeight);
		const weight = current.weight ?? baseWeight;
		// Mesma definição do estado do botão: `{600}` é mais pesado que o
		// bloco, mas não é o degrau de ênfase — apertar negrito nele precisa
		// subir para o degrau, não desligar.
		const isEmphasized = weight === emphasisWeight && canEmphasize;
		if (!isEmphasized && !canEmphasize) return;
		applyWeight(isEmphasized ? baseWeight : emphasisWeight);
	};
	const toggleItalic = () => toggleStyle("italic");
	const toggleUnderline = () => toggleStyle("underline");
	const toggleStrike = () => toggleStyle("strikeThrough");

	const detectSuggestions = useCallback(() => {
		if (dismissedSuggestionsRef.current) return;
		const selection = window.getSelection();
		if (
			!selection ||
			!selection.isCollapsed ||
			selection.rangeCount === 0
		) {
			setSuggestions(null);
			return;
		}
		const range = selection.getRangeAt(0);
		if (range.startContainer.nodeType !== Node.TEXT_NODE) {
			setSuggestions(null);
			return;
		}
		const before = (range.startContainer.textContent ?? "").slice(
			0,
			range.startOffset,
		);
		const match = findSuggestionMatch(before);
		if (!match) {
			setSuggestions(null);
			return;
		}
		setSuggestions((current) => ({
			...match,
			index: current?.query === match.query ? current.index : 0,
		}));
	}, []);

	const filteredSuggestions = useMemo(() => {
		if (!suggestions) return [] as PlaceholderOption[];
		return filterPlaceholders(placeholders, suggestions.query);
	}, [placeholders, suggestions]);

	const chooseSuggestion = (key: string) => {
		const selection = window.getSelection();
		const current = suggestions;
		if (selection && selection.rangeCount > 0 && current) {
			const range = selection.getRangeAt(0);
			if (
				range.startContainer.nodeType === Node.TEXT_NODE &&
				range.collapsed
			) {
				const offset = range.startOffset;
				const length = current.trigger.length + current.query.length;
				const start = offset - length;
				if (start >= 0) {
					const del = document.createRange();
					del.setStart(range.startContainer, start);
					del.setEnd(range.startContainer, offset);
					selection.removeAllRanges();
					selection.addRange(del);
					document.execCommand("delete");
					saveRange();
				}
			}
		}
		setSuggestions(null);
		insertPlaceholder(key);
	};

	const removeAdjacentChip = (direction: "back" | "forward"): boolean => {
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return false;
		const range = selection.getRangeAt(0);
		const inside = chipFromNode(range.startContainer);
		if (inside) {
			removePlaceholderChip(inside);
			emitChange(true);
			return true;
		}
		if (!selection.isCollapsed) {
			const editor = editorRef.current;
			const chips = editor ? selectedPlaceholderChips(editor) : [];
			if (chips.length === 0) return false;
			for (const chip of chips) removePlaceholderChip(chip);
			emitChange(true);
			return true;
		}
		const chip = findAdjacentChip(
			range.startContainer,
			range.startOffset,
			direction,
		);
		if (!chip) return false;
		removePlaceholderChip(chip);
		emitChange(true);
		return true;
	};

	const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
		const mod = event.metaKey || event.ctrlKey;
		if (mod && event.key.toLowerCase() === "b") {
			event.preventDefault();
			toggleBold();
			return;
		}
		if (mod && event.key.toLowerCase() === "i") {
			event.preventDefault();
			toggleItalic();
			return;
		}
		if (mod && event.key.toLowerCase() === "u") {
			event.preventDefault();
			toggleUnderline();
			return;
		}
		if (mod && event.shiftKey && event.key.toLowerCase() === "x") {
			event.preventDefault();
			toggleStrike();
			return;
		}
		if (
			!event.shiftKey &&
			(event.key === "ArrowLeft" || event.key === "ArrowRight")
		) {
			const editor = editorRef.current;
			const selectedChips = editor
				? selectedPlaceholderChips(editor)
				: [];
			if (selectedChips.length > 0) {
				event.preventDefault();
				if (event.key === "ArrowLeft") {
					placeCaretBeforeChip(selectedChips[0]!);
				} else {
					placeCaretAfterChip(
						selectedChips[selectedChips.length - 1]!,
					);
				}
				saveRange();
				return;
			}
			const selection = window.getSelection();
			if (
				selection &&
				selection.rangeCount > 0 &&
				selection.isCollapsed
			) {
				const range = selection.getRangeAt(0);
				const inside = chipFromNode(range.startContainer);
				if (inside) {
					event.preventDefault();
					selectPlaceholderChip(inside);
					saveRange();
					return;
				}
				const adjacent = findAdjacentChip(
					range.startContainer,
					range.startOffset,
					event.key === "ArrowLeft" ? "back" : "forward",
				);
				if (adjacent) {
					event.preventDefault();
					selectPlaceholderChip(adjacent);
					saveRange();
					return;
				}
			}
		}
		if (event.key === " ") {
			const editor = editorRef.current;
			const selectedChips = editor
				? selectedPlaceholderChips(editor)
				: [];
			const chip = selectedChips[selectedChips.length - 1];
			if (chip) {
				event.preventDefault();
				insertSpaceAfterChip(chip);
				emitChange();
				saveRange();
				return;
			}
		}
		if (suggestions && filteredSuggestions.length > 0) {
			if (event.key === "ArrowDown" || event.key === "ArrowUp") {
				event.preventDefault();
				const direction = event.key === "ArrowDown" ? 1 : -1;
				setSuggestions((current) =>
					current
						? {
								...current,
								index:
									(current.index +
										direction +
										filteredSuggestions.length) %
									filteredSuggestions.length,
							}
						: current,
				);
				return;
			}
			if (event.key === "Enter" || event.key === "Tab") {
				event.preventDefault();
				const item = filteredSuggestions[suggestions.index];
				if (item) chooseSuggestion(item.key);
				return;
			}
			if (event.key === "Escape") {
				event.preventDefault();
				dismissedSuggestionsRef.current = true;
				setSuggestions(null);
				return;
			}
		}
		if (event.key === "Enter") {
			event.preventDefault();
			document.execCommand("insertLineBreak");
			emitChange();
			return;
		}
		if (event.key === "Backspace" && removeAdjacentChip("back")) {
			event.preventDefault();
			return;
		}
		if (event.key === "Delete" && removeAdjacentChip("forward")) {
			event.preventDefault();
		}
	};

	const onPaste = (event: React.ClipboardEvent<HTMLDivElement>) => {
		event.preventDefault();
		const text = event.clipboardData.getData("text/plain");
		if (text) insertText(text.replace(/\r\n/g, "\n"));
	};

	const editorArea = (
		<div
			className={cn(
				"relative",
				previewMode === "tabs" && mode === "preview" && "hidden",
			)}
		>
			<div
				ref={editorRef}
				contentEditable={!readOnly}
				suppressContentEditableWarning
				tabIndex={0}
				role="textbox"
				aria-multiline
				aria-readonly={readOnly || undefined}
				aria-label={placeholder ?? "Texto do certificado"}
				className={cn(
					"border-input bg-background focus-visible:ring-ring overflow-auto rounded-md border px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap outline-none focus-visible:ring-2",
					minHeightClassName,
					className,
				)}
				style={{
					fontFamily: family?.trim() || undefined,
					fontWeight: baseWeight,
				}}
				onPointerDown={(event) => {
					if (readOnly) return;
					const chip = chipFromNode(event.target as Node);
					if (!chip) return;
					event.preventDefault();
					editorRef.current?.focus({ preventScroll: true });
					selectPlaceholderChip(chip);
					saveRange();
				}}
				onInput={() => {
					if (readOnly) return;
					dismissedSuggestionsRef.current = false;
					const chipCount =
						editorRef.current?.querySelectorAll(
							"[data-placeholder]",
						).length ?? 0;
					const removedChip = chipCount < lastChipCountRef.current;
					lastChipCountRef.current = chipCount;
					emitChange(removedChip);
					detectSuggestions();
				}}
				onKeyDown={readOnly ? undefined : onKeyDown}
				onKeyUp={() => {
					if (readOnly) return;
					selectChipAtCaret();
					saveRange();
					detectSuggestions();
					syncStyleState();
				}}
				onMouseUp={() => {
					if (readOnly) return;
					selectChipAtCaret();
					saveRange();
					detectSuggestions();
					syncStyleState();
				}}
				onDoubleClick={(event) => {
					if (readOnly) return;
					const chip = chipFromNode(event.target as Node);
					if (!chip) {
						// A seleção da palavra pode ser consolidada depois do
						// `mouseup`; sem esta releitura a toolbar ficava com o
						// estado do caret anterior.
						window.setTimeout(syncStyleState, 0);
						return;
					}
					event.preventDefault();
					event.stopPropagation();
					selectPlaceholderChip(chip);
				}}
				onFocus={saveRange}
				onBlur={() => {
					window.setTimeout(() => setSuggestions(null), 120);
				}}
				onPaste={readOnly ? undefined : onPaste}
			/>
			{!value ? (
				<span className="text-muted-foreground pointer-events-none absolute top-2 left-3 text-sm">
					{placeholder ?? "Digite o texto do certificado…"}
				</span>
			) : null}
			{suggestions && filteredSuggestions.length > 0 ? (
				<PlaceholderSuggestions
					items={filteredSuggestions}
					index={suggestions.index}
					onChoose={chooseSuggestion}
					className="mt-1"
				/>
			) : null}
		</div>
	);

	return (
		<div className="flex flex-col gap-2">
			<div className="bg-muted/40 flex flex-wrap items-center gap-1 rounded-md border p-1.5">
				<Button
					type="button"
					size="icon-sm"
					variant="ghost"
					className={editorStyleButtonClass(emphasized, "h-8 px-2")}
					aria-pressed={emphasized}
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleBold}
					title={
						canEmphasize
							? "Negrito (Ctrl+B)"
							: "A família não tem peso acima do bloco"
					}
					disabled={readOnly || !canEmphasize}
				>
					<Bold className="size-4" />
				</Button>
				<Button
					type="button"
					size="icon-sm"
					variant="ghost"
					className={editorStyleButtonClass(
						activeStyles.italic,
						"h-8 px-2",
					)}
					aria-pressed={activeStyles.italic}
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleItalic}
					title="Itálico (Ctrl+I)"
					disabled={readOnly}
				>
					<Italic className="size-4" />
				</Button>
				<Button
					type="button"
					size="icon-sm"
					variant="ghost"
					className={editorStyleButtonClass(
						activeStyles.underline,
						"h-8 px-2",
					)}
					aria-pressed={activeStyles.underline}
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleUnderline}
					title="Sublinhado (Ctrl+U)"
					disabled={readOnly}
				>
					<Underline className="size-4" />
				</Button>
				<Button
					type="button"
					size="icon-sm"
					variant={activeStyles.strike ? "secondary" : "ghost"}
					className="h-8 px-2"
					aria-pressed={activeStyles.strike}
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleStrike}
					title="Riscado (Ctrl+Shift+X)"
					disabled={readOnly}
				>
					<Strikethrough className="size-4" />
				</Button>
				{weightOptions.length > 1 ? (
					<Select
						value={String(effectiveWeight)}
						onValueChange={(next) => applyWeight(Number(next))}
					>
						<SelectTrigger
							className="h-8 w-[10.5rem] text-xs"
							aria-label="Peso da fonte"
							disabled={readOnly}
						>
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{weightOptions.map((weight) => (
								<SelectItem key={weight} value={String(weight)}>
									{weightLabel(weight)}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				) : null}
				{previewMode === "tabs" ? (
					<div className="ml-auto flex items-center gap-1">
						<Button
							type="button"
							size="icon-sm"
							variant={mode === "edit" ? "secondary" : "ghost"}
							className="h-8 px-2 text-xs"
							onClick={() => setMode("edit")}
						>
							<Pencil className="size-3.5" /> Editar
						</Button>
						<Button
							type="button"
							size="icon-sm"
							variant={mode === "preview" ? "secondary" : "ghost"}
							className="h-8 px-2 text-xs"
							onClick={() => setMode("preview")}
						>
							<Eye className="size-3.5" /> Prévia
						</Button>
					</div>
				) : null}
			</div>

			{editorArea}
			{previewMode === "tabs" && mode === "preview" ? (
				<RichPreview value={value} labels={labels} />
			) : null}
			{previewMode === "inline" ? (
				<div className="flex flex-col gap-1">
					<span className="text-muted-foreground text-xs font-medium">
						Prévia
					</span>
					<RichPreview value={value} labels={labels} />
				</div>
			) : null}
		</div>
	);
}
