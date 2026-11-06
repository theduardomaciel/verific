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

export interface PlaceholderOption {
	/** Chave sem `{{ }}`, ex.: `participant_name` ou `form:curso`. */
	key: string;
	label: string;
}

interface SuggestionState {
	query: string;
	trigger: "/" | "{{";
	index: number;
}

interface RichTextEditorProps {
	value: string;
	onChange: (value: string) => void;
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

function hueFor(key: string): number {
	let hash = 0;
	for (let index = 0; index < key.length; index++) {
		hash = (hash * 31 + key.charCodeAt(index)) % 360;
	}
	return hash;
}

const CHIP_STYLE = (key: string) => {
	const hue = hueFor(key);
	return {
		background: `hsl(${hue} 85% 91%)`,
		color: `hsl(${hue} 65% 28%)`,
		border: `1px solid hsl(${hue} 70% 78%)`,
	};
};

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
			html += `<strong>${renderInlineHtml(part.slice(2, -2), labels)}</strong>`;
			continue;
		}
		if (part.startsWith("^^") && part.endsWith("^^") && part.length > 4) {
			html += `<em>${renderInlineHtml(part.slice(2, -2), labels)}</em>`;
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
			const style = CHIP_STYLE(key);
			html += `<span contenteditable="false" data-placeholder="${escapeHtml(
				key,
			)}" title="{{${escapeHtml(key)}}} — ${escapeHtml(label)}" style="display:inline-block;white-space:nowrap;border-radius:4px;padding:0 4px;font-weight:600;font-size:0.95em;background:${style.background};color:${style.color};border:${style.border};">${escapeHtml(label)}</span>`;
			continue;
		}
		html += escapeHtml(part);
	}
	return html;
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

function serializeNode(node: Node): string {
	if (node.nodeType === Node.TEXT_NODE) {
		return (node.textContent ?? "")
			.replace(/\u200B/g, "")
			.replace(/\u00A0/g, " ");
	}
	if (!(node instanceof HTMLElement)) {
		return Array.from(node.childNodes).map(serializeNode).join("");
	}
	if (node.hasAttribute("data-placeholder")) {
		return `{{${node.getAttribute("data-placeholder") ?? ""}}}`;
	}
	if (node.tagName === "BR") return "\n";
	if (node.tagName === "STRONG" || node.tagName === "B") {
		return `**${Array.from(node.childNodes).map(serializeNode).join("")}**`;
	}
	if (node.tagName === "EM" || node.tagName === "I") {
		return `^^${Array.from(node.childNodes).map(serializeNode).join("")}^^`;
	}
	if (node.tagName === "U" || node.tagName === "INS") {
		return `__${Array.from(node.childNodes).map(serializeNode).join("")}__`;
	}
	if (
		node.tagName === "S" ||
		node.tagName === "STRIKE" ||
		node.tagName === "DEL"
	) {
		return `~~${Array.from(node.childNodes).map(serializeNode).join("")}~~`;
	}
	if (node.tagName === "DIV" || node.tagName === "P") {
		return `\n${Array.from(node.childNodes).map(serializeNode).join("")}`;
	}
	return Array.from(node.childNodes).map(serializeNode).join("");
}

export function serializeEditor(root: HTMLElement): string {
	return Array.from(root.childNodes)
		.map(serializeNode)
		.join("")
		.replace(/\n{3,}/g, "\n\n")
		.replace(/^\n+/, "")
		.replace(/\n+$/, "");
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
			const style = CHIP_STYLE(key);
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
	const [mode, setMode] = useState<"edit" | "preview">("edit");
	const [suggestions, setSuggestions] = useState<SuggestionState | null>(
		null,
	);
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
	}, [value, html]);

	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		if (!editor.innerHTML && value) {
			editor.innerHTML = valueToHtml(value, labels);
		}
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- only on mount/labels change
	}, [labels]);

	const emitChange = useCallback(() => {
		const editor = editorRef.current;
		if (!editor) return;
		const next = serializeEditor(editor);
		if (next === lastValueRef.current) return;
		lastValueRef.current = next;
		onChange(next);
	}, [onChange]);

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
		emitChange();
		saveRange();
	};

	const createChip = (key: string): HTMLSpanElement => {
		const label = labels.get(key.toLowerCase()) ?? key;
		const style = CHIP_STYLE(key);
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
		const chip = createChip(key);
		const tail = document.createTextNode("\u200B");
		range.insertNode(chip);
		chip.after(tail);
		const after = document.createRange();
		after.setStart(tail, 0);
		after.collapse(true);
		selection.removeAllRanges();
		selection.addRange(after);
		savedRangeRef.current = after.cloneRange();
		emitChange();
	};

	const toggleStyle = (
		command: "bold" | "italic" | "underline" | "strikeThrough",
	) => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) focusEditorEnd();
		// `styleWithCSS=false` produz <b>/<i>/<u>/<strike> (o serializador
		// entende essas tags) em vez de styles inline, que não sobreviveriam
		// ao snapshot.
		document.execCommand("styleWithCSS", false, "false");
		document.execCommand(command, false);
		emitChange();
		saveRange();
	};

	const toggleBold = () => toggleStyle("bold");
	const toggleItalic = () => toggleStyle("italic");
	const toggleUnderline = () => toggleStyle("underline");
	const toggleStrike = () => toggleStyle("strikeThrough");

	const detectSuggestions = useCallback(() => {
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
		const braces = /\{\{([a-z0-9_:]*)$/i.exec(before);
		const slash = /(?:^|\s)\/([a-z0-9_:]*)$/i.exec(before);
		const match = braces ?? slash;
		if (!match) {
			setSuggestions(null);
			return;
		}
		const query = (match[1] ?? "").toLowerCase();
		setSuggestions((current) => ({
			query,
			trigger: braces ? "{{" : "/",
			index: current?.query === query ? current.index : 0,
		}));
	}, []);

	const filteredSuggestions = useMemo(() => {
		if (!suggestions) return [] as PlaceholderOption[];
		const query = suggestions.query;
		return placeholders
			.filter(
				(item) =>
					!query ||
					item.key.toLowerCase().includes(query) ||
					item.label.toLowerCase().includes(query),
			)
			.slice(0, 8);
	}, [placeholders, suggestions]);

	useEffect(() => {
		if (!suggestions || filteredSuggestions.length === 0) return;
		const panel = document.querySelector<HTMLElement>(
			"[data-field-suggestions]",
		);
		panel
			?.querySelector<HTMLElement>(
				`[data-suggestion-index="${suggestions.index}"]`,
			)
			?.scrollIntoView({ block: "nearest" });
	}, [suggestions, filteredSuggestions.length]);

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
		if (
			!selection ||
			selection.rangeCount === 0 ||
			!selection.isCollapsed
		) {
			return false;
		}
		const range = selection.getRangeAt(0);
		const container = range.startContainer;
		const offset = range.startOffset;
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
		} else if (container.nodeType === Node.ELEMENT_NODE) {
			const children = container.childNodes;
			candidate =
				direction === "back"
					? (children[offset - 1] ?? null)
					: (children[offset] ?? null);
		}
		if (
			candidate instanceof HTMLElement &&
			candidate.hasAttribute("data-placeholder")
		) {
			candidate.remove();
			emitChange();
			return true;
		}
		return false;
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
				onInput={() => {
					if (readOnly) return;
					emitChange();
					detectSuggestions();
				}}
				onKeyDown={readOnly ? undefined : onKeyDown}
				onKeyUp={() => {
					if (readOnly) return;
					saveRange();
					detectSuggestions();
				}}
				onMouseUp={() => {
					if (readOnly) return;
					saveRange();
					detectSuggestions();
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
				<div
					data-field-suggestions
					className="bg-popover mt-1 max-h-60 overflow-auto rounded-md border shadow-md"
					role="listbox"
					aria-label="Campos disponíveis"
				>
					<div className="text-muted-foreground border-b px-3 py-1.5 text-xs">
						Campos — digite para filtrar
					</div>
					{filteredSuggestions.map((item, index) => (
						<button
							key={item.key}
							type="button"
							data-suggestion-index={index}
							role="option"
							aria-selected={index === suggestions.index}
							className={cn(
								"flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm",
								index === suggestions.index &&
									"bg-accent text-accent-foreground",
							)}
							onMouseDown={(event) => event.preventDefault()}
							onClick={() => chooseSuggestion(item.key)}
						>
							<span className="font-mono text-xs">
								{"{{"}
								{item.key}
								{"}}"}
							</span>
							<span className="text-muted-foreground truncate text-xs">
								{item.label}
							</span>
						</button>
					))}
				</div>
			) : null}
		</div>
	);

	return (
		<div className="flex flex-col gap-2">
			<div className="bg-muted/40 flex flex-wrap items-center gap-1 rounded-md border p-1.5">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-8 px-2"
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleBold}
					title="Negrito (Ctrl+B)"
					disabled={readOnly}
				>
					<Bold className="size-4" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-8 px-2"
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleItalic}
					title="Itálico (Ctrl+I)"
					disabled={readOnly}
				>
					<Italic className="size-4" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-8 px-2"
					onMouseDown={(event) => event.preventDefault()}
					onClick={toggleUnderline}
					title="Sublinhado (Ctrl+U)"
					disabled={readOnly}
				>
					<Underline className="size-4" />
				</Button>
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-8 px-2"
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
							size="sm"
							variant={mode === "edit" ? "secondary" : "ghost"}
							className="h-8 px-2 text-xs"
							onClick={() => setMode("edit")}
						>
							<Pencil className="size-3.5" /> Editar
						</Button>
						<Button
							type="button"
							size="sm"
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

			<p className="text-muted-foreground text-xs">
				Digite <code className="bg-muted rounded px-1">/</code> ou{" "}
				<code className="bg-muted rounded px-1">{"{{"}</code> para
				inserir campos.
			</p>
		</div>
	);
}
