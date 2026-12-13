"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Bold, Check, Italic, Strikethrough, Underline } from "lucide-react";

import { Button } from "@/components/ui/button";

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
import {
	EMPTY_RICH_TEXT_STYLE,
	normalizeEditorText,
	readRichTextStyleState,
	serializeEditor,
	valueToHtml,
} from "./rich-text-editor";

interface SuggestionState {
	query: string;
	trigger: "/" | "{{";
	index: number;
}

/**
 * Editor de texto ancorado sobre o elemento no próprio canvas.
 *
 * Compartilha a serialização/chips/sugestões do `RichTextEditor`, mas sem a
 * barra completa: o objetivo é corrigir o texto olhando para o layout real.
 */
export function InlineTextEditor({
	value,
	onChange,
	onClose,
	placeholders,
	style,
	height,
	fontFamily,
	fontSize,
	fontWeight,
	lineHeight,
	color,
	textAlign,
	toolbarPlacement = "above",
	toolbarAlign = "left",
	className,
}: {
	value: string;
	onChange: (value: string, options?: { historyBoundary?: boolean }) => void;
	onClose: () => void;
	placeholders: PlaceholderOption[];
	/** Posição/tamanho em relação ao contêiner do canvas. */
	style?: React.CSSProperties;
	height?: string;
	fontFamily: string;
	/** Tamanho em `cqw` (o contêiner do canvas define a largura). */
	fontSize: string;
	fontWeight: number;
	lineHeight: number;
	color: string;
	textAlign: "left" | "center" | "right";
	toolbarPlacement?: "above" | "below" | "inside";
	toolbarAlign?: "left" | "right";
	className?: string;
}) {
	const editorRef = useRef<HTMLDivElement | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const lastValueRef = useRef(normalizeEditorText(value));
	const savedRangeRef = useRef<Range | null>(null);
	const dismissedSuggestionsRef = useRef(false);
	const lastChipCountRef = useRef(0);
	const [suggestions, setSuggestions] = useState<SuggestionState | null>(
		null,
	);
	const [activeStyles, setActiveStyles] = useState(EMPTY_RICH_TEXT_STYLE);

	const emphasisWeight = emphasisFor(fontWeight);
	const canEmphasize = emphasisWeight > fontWeight;
	const effectiveWeight = activeStyles.weight ?? fontWeight;
	// Só o degrau de ênfase conta como negrito: um `{600}` é "mais pesado que
	// o bloco", mas não é o botão de negrito — se fosse, o botão nasceria ativo
	// e o clique seguinte não teria o que desligar.
	const emphasized =
		effectiveWeight === emphasisWeight && emphasisWeight > fontWeight;

	const syncStyleState = useCallback(() => {
		const editor = editorRef.current;
		if (!editor) return;
		const next = readRichTextStyleState(editor, fontWeight);
		setActiveStyles((current) =>
			current.bold === next.bold &&
			current.italic === next.italic &&
			current.underline === next.underline &&
			current.strike === next.strike &&
			current.weight === next.weight
				? current
				: next,
		);
	}, []);

	// O chip é atômico: se o navegador colocar o caret dentro dele, move para
	// depois do chip. A seleção do chip inteiro (duplo clique) é preservada.
	useEffect(() => {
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
	}, [syncStyleState]);

	// Mesmo cálculo do canvas/PDF: o negrito sintetiza um peso mais forte.
	const boldWeight = Math.max(700, Math.min(900, fontWeight + 300));
	// O SVG começa a primeira linha pela ascent da fonte; o CSS centraliza o
	// glifo dentro do line-height. Compensa esse leading para o texto não
	// "pular" ao entrar no editor.
	const baselineOffsetEm = useMemo(() => {
		if (typeof document === "undefined") return 0;
		const context = document.createElement("canvas").getContext("2d");
		if (!context) return 0;
		const family = fontFamily.trim().replace(/"/g, "") || "Poppins";
		const metricsFor = (weight: number) => {
			context.font = `${weight} 1000px "${family}", "Poppins", sans-serif`;
			const metrics = context.measureText("MgjÇÁ");
			return {
				ascent: Number.isFinite(metrics.fontBoundingBoxAscent)
					? metrics.fontBoundingBoxAscent / 1000
					: 1,
				descent: Number.isFinite(metrics.fontBoundingBoxDescent)
					? metrics.fontBoundingBoxDescent / 1000
					: 0.25,
			};
		};
		const normal = metricsFor(fontWeight);
		const bold = metricsFor(boldWeight);
		const ascent = Math.max(normal.ascent, bold.ascent);
		const descent = Math.max(normal.descent, bold.descent);
		const offset = (ascent + descent - lineHeight) / 2;
		return Math.max(-0.25, Math.min(0.25, offset));
	}, [fontFamily, fontWeight, boldWeight, lineHeight]);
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
	const displayValue = useMemo(() => normalizeEditorText(value), [value]);
	const html = useMemo(
		() => valueToHtml(displayValue, labels),
		[displayValue, labels],
	);
	const filteredSuggestions = useMemo(
		() =>
			suggestions
				? filterPlaceholders(placeholders, suggestions.query)
				: [],
		[placeholders, suggestions],
	);

	// Conteúdo inicial + foco no fim.
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.innerHTML = html;
		lastChipCountRef.current =
			editor.querySelectorAll("[data-placeholder]").length;
		editor.focus();
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		selection?.removeAllRanges();
		selection?.addRange(range);
		savedRangeRef.current = range.cloneRange();
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- conteúdo inicial apenas
	}, []);

	// Mudanças externas (undo, reset) refletem no DOM sem mexer no caret.
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		if (displayValue === lastValueRef.current) return;
		lastValueRef.current = displayValue;
		editor.innerHTML = html;
		lastChipCountRef.current =
			editor.querySelectorAll("[data-placeholder]").length;
	}, [displayValue, html]);

	// Clique fora encerra a edição.
	useEffect(() => {
		const onPointerDown = (event: PointerEvent) => {
			const root = rootRef.current;
			if (!root) return;
			const target = event.target;
			if (target instanceof Node && root.contains(target)) return;
			onClose();
		};
		window.addEventListener("pointerdown", onPointerDown, true);
		return () =>
			window.removeEventListener("pointerdown", onPointerDown, true);
	}, [onClose]);

	const saveRange = () => {
		const selection = window.getSelection();
		const editor = editorRef.current;
		if (!selection || selection.rangeCount === 0 || !editor) return;
		const range = selection.getRangeAt(0);
		if (editor.contains(range.commonAncestorContainer)) {
			savedRangeRef.current = range.cloneRange();
		}
	};

	const restoreRange = () => {
		const range = savedRangeRef.current;
		if (!range) return false;
		const selection = window.getSelection();
		if (!selection) return false;
		try {
			selection.removeAllRanges();
			selection.addRange(range);
			return true;
		} catch {
			return false;
		}
	};

	const focusEditorEnd = () => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		selection?.removeAllRanges();
		selection?.addRange(range);
		savedRangeRef.current = range.cloneRange();
	};

	const emitChange = (historyBoundary = false) => {
		const editor = editorRef.current;
		if (!editor) return;
		lastChipCountRef.current =
			editor.querySelectorAll("[data-placeholder]").length;
		const next = serializeEditor(editor, { baseWeight: fontWeight });
		if (next === lastValueRef.current) return;
		lastValueRef.current = next;
		onChange(next, { historyBoundary });
	};

	const detectSuggestions = () => {
		if (dismissedSuggestionsRef.current) return;
		const selection = window.getSelection();
		const editor = editorRef.current;
		if (
			!selection ||
			!selection.isCollapsed ||
			selection.rangeCount === 0 ||
			!editor
		) {
			setSuggestions(null);
			return;
		}
		const range = selection.getRangeAt(0);
		if (
			!editor.contains(range.commonAncestorContainer) ||
			range.startContainer.nodeType !== Node.TEXT_NODE
		) {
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
		// entende essas tags) em vez de styles inline.
		document.execCommand("styleWithCSS", false, "false");
		document.execCommand(command, false);
		emitChange(true);
		saveRange();
		syncStyleState();
	};

	/**
	 * Mesmo eixo de peso do editor do painel: o botão grava o degrau de ênfase
	 * do bloco (ou devolve o trecho ao peso base), então ele nunca fica
	 * "ligado" sem ter o que desligar.
	 */
	const toggleBold = () => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		const range =
			liveRangeIn(editor) ??
			(restoreRange() ? null : (focusEditorEnd(), liveRangeIn(editor)));
		if (!range || range.collapsed) return;
		const state = readRichTextStyleState(editor, fontWeight);
		const weight = state.weight ?? fontWeight;
		const emphasis = emphasisFor(fontWeight);
		const canEmphasize = emphasis > fontWeight;
		const isEmphasized = weight === emphasis && canEmphasize;
		if (!isEmphasized && !canEmphasize) return;
		try {
			applyWeightToRange(
				range,
				isEmphasized ? fontWeight : emphasis,
				fontWeight,
			);
		} catch {
			return;
		}
		emitChange(true);
		saveRange();
		syncStyleState();
	};
	const toggleItalic = () => toggleStyle("italic");
	const toggleUnderline = () => toggleStyle("underline");
	const toggleStrike = () => toggleStyle("strikeThrough");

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
		if (event.key === "Escape") {
			event.preventDefault();
			onClose();
			return;
		}
		if (event.key === "Backspace" && removeAdjacentChip("back")) {
			event.preventDefault();
			return;
		}
		if (event.key === "Delete" && removeAdjacentChip("forward")) {
			event.preventDefault();
		}
		if (event.key === "Enter") {
			event.preventDefault();
			document.execCommand("insertLineBreak");
			emitChange();
			saveRange();
		}
	};

	return (
		<div
			ref={rootRef}
			className={className}
			style={style}
			onPointerDown={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<style>{`[data-inline-editor] :is(strong, b) { font-weight: ${boldWeight}; }`}</style>
			<div
				className={`bg-background/95 absolute flex items-center gap-1 rounded-md border p-1 shadow-sm ${
					toolbarPlacement === "below"
						? "top-full mt-1"
						: toolbarPlacement === "inside"
							? "top-1"
							: "-top-10"
				} ${
					toolbarAlign === "right"
						? toolbarPlacement === "inside"
							? "right-1"
							: "right-0"
						: toolbarPlacement === "inside"
							? "left-1"
							: "left-0"
				}`}
			>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className={editorStyleButtonClass(
						emphasized,
						"h-6 w-6 p-0",
					)}
					aria-pressed={emphasized}
					aria-label="Negrito"
					title="Negrito (Ctrl+B)"
					disabled={!canEmphasize}
					onPointerDown={(event) => {
						event.preventDefault();
						event.stopPropagation();
					}}
					onClick={toggleBold}
				>
					<Bold className="size-3.5" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className={editorStyleButtonClass(
						activeStyles.italic,
						"h-6 w-6 p-0",
					)}
					aria-pressed={activeStyles.italic}
					aria-label="Itálico"
					title="Itálico (Ctrl+I)"
					onPointerDown={(event) => {
						event.preventDefault();
						event.stopPropagation();
					}}
					onClick={toggleItalic}
				>
					<Italic className="size-3.5" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className={editorStyleButtonClass(
						activeStyles.underline,
						"h-6 w-6 p-0",
					)}
					aria-pressed={activeStyles.underline}
					aria-label="Sublinhado"
					title="Sublinhado (Ctrl+U)"
					onPointerDown={(event) => {
						event.preventDefault();
						event.stopPropagation();
					}}
					onClick={toggleUnderline}
				>
					<Underline className="size-3.5" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className={editorStyleButtonClass(
						activeStyles.strike,
						"h-6 w-6 p-0",
					)}
					aria-pressed={activeStyles.strike}
					aria-label="Riscado"
					title="Riscado (Ctrl+Shift+X)"
					onPointerDown={(event) => {
						event.preventDefault();
						event.stopPropagation();
					}}
					onClick={toggleStrike}
				>
					<Strikethrough className="size-3.5" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-6 px-1.5"
					onPointerDown={(event) => {
						event.preventDefault();
						event.stopPropagation();
					}}
					onClick={onClose}
				>
					<Check className="size-3.5" />
					Concluir
				</Button>
			</div>
			<div
				ref={editorRef}
				data-inline-editor
				role="textbox"
				aria-label="Editar texto no layout"
				aria-multiline
				tabIndex={0}
				contentEditable
				suppressContentEditableWarning
				spellCheck={false}
				className="w-full overflow-y-auto outline-none"
				style={{
					background: "transparent",
					height,
					fontFamily,
					fontSize,
					fontWeight,
					lineHeight,
					color,
					textAlign,
					whiteSpace: "pre-wrap",
					wordBreak: "break-word",
					transform:
						baselineOffsetEm !== 0
							? `translateY(${baselineOffsetEm}em)`
							: undefined,
				}}
				onPointerDown={(event) => {
					const chip = chipFromNode(event.target as Node);
					if (!chip) return;
					event.preventDefault();
					editorRef.current?.focus({ preventScroll: true });
					selectPlaceholderChip(chip);
					saveRange();
				}}
				onInput={() => {
					dismissedSuggestionsRef.current = false;
					const editor = editorRef.current;
					const chipCount =
						editor?.querySelectorAll("[data-placeholder]").length ??
						0;
					const removedChip = chipCount < lastChipCountRef.current;
					lastChipCountRef.current = chipCount;
					emitChange(removedChip);
					saveRange();
					detectSuggestions();
				}}
				onKeyDown={onKeyDown}
				onKeyUp={() => {
					selectChipAtCaret();
					saveRange();
					detectSuggestions();
					syncStyleState();
				}}
				onMouseUp={() => {
					selectChipAtCaret();
					saveRange();
					detectSuggestions();
					syncStyleState();
				}}
				onDoubleClick={(event) => {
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
				onPaste={(event) => {
					event.preventDefault();
					const text = event.clipboardData.getData("text/plain");
					if (!text) return;
					document.execCommand(
						"insertText",
						false,
						text.replace(/\r\n/g, "\n"),
					);
					emitChange(true);
					saveRange();
				}}
			/>
			{suggestions && filteredSuggestions.length > 0 ? (
				<PlaceholderSuggestions
					items={filteredSuggestions}
					index={suggestions.index}
					onChoose={chooseSuggestion}
					className="absolute top-full left-0 z-50 mt-1 w-72"
				/>
			) : null}
		</div>
	);
}
