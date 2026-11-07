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

import { Button } from "@/components/ui/button";

import { cn } from "@/lib/utils";

import { editorStyleButtonClass } from "./editor-style-button";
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
	/(\*\*[\s\S]*?\*\*|\^\^[\s\S]*?\^\^|__[\s\S]*?__|~~[\s\S]*?~~|\{\{\s*[a-z0-9_:]+\s*\}\})/gi;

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
		const placeholder = /^\{\{\s*([a-z0-9_:]+)\s*\}\}$/i.exec(part);
		if (placeholder?.[1]) {
			const key = placeholder[1].toLowerCase();
			const label = labels.get(key) ?? key;
			const style = placeholderChipStyle(key);
			// O \u200B depois do chip é o ponto de caret: sem ele, um campo
			// no fim do texto não aceita digitação/Backspace nem seleção.
			html += `<span class="placeholder-chip" contenteditable="false" data-placeholder="${escapeHtml(
				key,
			)}" title="{{${escapeHtml(key)}}} — ${escapeHtml(label)}" style="display:inline-block;white-space:nowrap;border-radius:4px;padding:0 4px;font-family:system-ui,-apple-system,Segoe UI,sans-serif;font-size:0.95em;user-select:none;background:${style.background};color:${style.color};border:${style.border};">${escapeHtml(label)}</span>\u200B`;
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
	let { bold, italic, underline, strike } = inherited;
	const tag = node.tagName;
	if (tag === "STRONG" || tag === "B") bold = true;
	if (tag === "EM" || tag === "I") italic = true;
	if (tag === "U" || tag === "INS") underline = true;
	if (tag === "S" || tag === "STRIKE" || tag === "DEL") strike = true;

	const weight = Number.parseInt(node.style.fontWeight, 10);
	if (Number.isFinite(weight)) {
		bold = weight >= 600;
	} else {
		const fontWeight = node.style.fontWeight.toLowerCase();
		if (fontWeight === "bold" || fontWeight === "bolder") bold = true;
		else if (fontWeight === "normal" || fontWeight === "lighter") {
			bold = false;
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

	return { bold, italic, underline, strike };
}

function applyMarkers(text: string, styles: InlineStyles): string {
	if (!text) return "";
	let output = text;
	if (styles.bold) output = `**${output}**`;
	if (styles.italic) output = `^^${output}^^`;
	if (styles.underline) output = `__${output}__`;
	if (styles.strike) output = `~~${output}~~`;
	return output;
}

function serializeNode(node: Node, inherited: InlineStyles): string {
	if (node.nodeType === Node.TEXT_NODE) {
		const text = (node.textContent ?? "")
			.replace(/\u200B/g, "")
			.replace(/\u00A0/g, " ");
		return applyMarkers(text, inherited);
	}
	if (!(node instanceof HTMLElement)) {
		return Array.from(node.childNodes)
			.map((child) => serializeNode(child, inherited))
			.join("");
	}
	if (node.hasAttribute("data-placeholder")) {
		return applyMarkers(
			`{{${node.getAttribute("data-placeholder") ?? ""}}}`,
			inherited,
		);
	}
	if (node.tagName === "BR") return "\n";
	const styles = resolveStyles(node, inherited);
	const children = Array.from(node.childNodes)
		.map((child) => serializeNode(child, styles))
		.join("");
	if (node.tagName === "DIV" || node.tagName === "P") {
		return `\n${children}`;
	}
	return children;
}

export function serializeEditor(root: HTMLElement): string {
	return Array.from(root.childNodes)
		.map((node) => serializeNode(node, NO_STYLES))
		.join("")
		.replace(/\n{3,}/g, "\n\n")
		.replace(/^\n+/, "")
		.replace(/\n+$/, "");
}

export interface RichTextStyleState {
	bold: boolean;
	italic: boolean;
	underline: boolean;
	strike: boolean;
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

/** Estilos ativos na seleção atual (chip ou texto), para a toolbar. */
export function readRichTextStyleState(
	editor: HTMLElement,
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
		(range.startContainer instanceof HTMLElement
			? range.startContainer
			: (range.startContainer.parentElement ?? null));
	if (!target || !editor.contains(target)) return EMPTY_RICH_TEXT_STYLE;
	const styles = resolveStylesAtNode(editor, target);
	return {
		bold: styles.bold,
		italic: styles.italic,
		underline: styles.underline,
		strike: styles.strike,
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
		const placeholder = /^\{\{\s*([a-z0-9_:]+)\s*\}\}$/i.exec(part);
		if (placeholder?.[1]) {
			const key = placeholder[1].toLowerCase();
			const style = placeholderChipStyle(key);
			nodes.push(
				<span
					key={index}
					className="mx-0.5 inline-block rounded px-1 text-[0.9em] font-semibold"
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
		const next = readRichTextStyleState(editor);
		setActiveStyles((current) =>
			current.bold === next.bold &&
			current.italic === next.italic &&
			current.underline === next.underline &&
			current.strike === next.strike
				? current
				: next,
		);
	}, []);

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
			const next = serializeEditor(editor);
			if (next === lastValueRef.current) return;
			lastValueRef.current = next;
			onChange(next, { historyBoundary });
		},
		[onChange],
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

	const toggleStyle = (
		command: "bold" | "italic" | "underline" | "strikeThrough",
	) => {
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

	const toggleBold = () => toggleStyle("bold");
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
					if (!chip) return;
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
					className={editorStyleButtonClass(
						activeStyles.bold,
						"h-8 px-2",
					)}
					aria-pressed={activeStyles.bold}
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleBold}
					title="Negrito (Ctrl+B)"
					disabled={readOnly}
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
