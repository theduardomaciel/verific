"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Bold, Braces, Eye, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

import { cn } from "@/lib/utils";

export interface PlaceholderOption {
	/** Chave sem `{{ }}`, ex.: `participant_name` ou `form:curso`. */
	key: string;
	label: string;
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

/** Renderiza uma linha com `**negrito**` e chips de placeholder. */
function renderInlineHtml(text: string, labels: Map<string, string>): string {
	let html = "";
	const pattern = /(\*\*[\s\S]*?\*\*|\{\{\s*[a-z0-9_:]+\s*\}\})/gi;
	const parts = text.split(pattern);
	for (const part of parts) {
		if (!part) continue;
		if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
			html += `<strong>${renderInlineHtml(part.slice(2, -2), labels)}</strong>`;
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

function valueToHtml(value: string, labels: Map<string, string>): string {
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
	if (node.tagName === "DIV" || node.tagName === "P") {
		return `\n${Array.from(node.childNodes).map(serializeNode).join("")}`;
	}
	return Array.from(node.childNodes).map(serializeNode).join("");
}

function serializeEditor(root: HTMLElement): string {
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
	const pattern = /(\*\*[\s\S]*?\*\*|\{\{\s*[a-z0-9_:]+\s*\}\})/gi;
	const parts = text.split(pattern);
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
	return (
		<div className="bg-muted/30 min-h-24 rounded-md border p-3 text-sm whitespace-pre-wrap">
			{value.trim() ? (
				value.split("\n").map((line, index) => (
					<span key={index}>
						<PreviewInline text={line} labels={labels} />
						{index < value.split("\n").length - 1 ? "\n" : null}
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
}: RichTextEditorProps) {
	const editorRef = useRef<HTMLDivElement | null>(null);
	const lastValueRef = useRef(value);
	const savedRangeRef = useRef<Range | null>(null);
	const [mode, setMode] = useState<"edit" | "preview">("edit");
	const [placeholderPick, setPlaceholderPick] = useState("");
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

	const insertText = (text: string) => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) {
			const selection = window.getSelection();
			const range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
			selection?.removeAllRanges();
			selection?.addRange(range);
		}
		document.execCommand("insertText", false, text);
		emitChange();
		saveRange();
	};

	const insertPlaceholder = (key: string) => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		if (!restoreRange()) {
			const selection = window.getSelection();
			const range = document.createRange();
			range.selectNodeContents(editor);
			range.collapse(false);
			selection?.removeAllRanges();
			selection?.addRange(range);
		}
		const selection = window.getSelection();
		if (!selection || selection.rangeCount === 0) return;
		const range = selection.getRangeAt(0);
		range.deleteContents();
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

	const wrapBold = () => {
		const selection = window.getSelection();
		const selected = selection?.toString() ?? "";
		insertText(selected ? `**${selected}**` : "****");
		if (!selected) {
			const current = window.getSelection();
			if (current && current.rangeCount > 0) {
				const range = current.getRangeAt(0);
				if (range.startContainer.nodeType === Node.TEXT_NODE) {
					const offset = Math.max(0, range.startOffset - 2);
					range.setStart(range.startContainer, offset);
					range.collapse(true);
					current.removeAllRanges();
					current.addRange(range);
				}
			}
		}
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
			const onlyInvisible = /^​*$/.test(text);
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
			wrapBold();
			return;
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
		<div className="relative">
			<div
				ref={editorRef}
				contentEditable
				suppressContentEditableWarning
				tabIndex={0}
				role="textbox"
				aria-multiline
				aria-label={placeholder ?? "Texto do certificado"}
				className={cn(
					"border-input bg-background focus-visible:ring-ring overflow-auto rounded-md border px-3 py-2 text-sm leading-relaxed break-words whitespace-pre-wrap outline-none focus-visible:ring-2",
					minHeightClassName,
					className,
				)}
				onInput={emitChange}
				onKeyDown={onKeyDown}
				onKeyUp={saveRange}
				onMouseUp={saveRange}
				onFocus={saveRange}
				onPaste={onPaste}
			/>
			{!value ? (
				<span className="text-muted-foreground pointer-events-none absolute top-2 left-3 text-sm">
					{placeholder ?? "Digite o texto do certificado…"}
				</span>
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
					onClick={wrapBold}
					title="Negrito (Ctrl+B)"
				>
					<Bold className="size-4" />
				</Button>
				<Select
					value={placeholderPick}
					onValueChange={(key) => {
						setPlaceholderPick("");
						if (key) insertPlaceholder(key);
					}}
				>
					<SelectTrigger
						size="sm"
						className="h-8 w-auto gap-1 text-xs"
					>
						<Braces className="size-3.5" />
						<SelectValue placeholder="Inserir campo" />
					</SelectTrigger>
					<SelectContent className="max-h-72">
						{placeholders.map((item) => (
							<SelectItem key={item.key} value={item.key}>
								<span className="font-mono text-xs">
									{"{{"}
									{item.key}
									{"}}"}
								</span>
								<span className="text-muted-foreground ml-2">
									{item.label}
								</span>
							</SelectItem>
						))}
					</SelectContent>
				</Select>
				<span className="text-muted-foreground hidden text-xs sm:inline">
					Use negrito e campos; o restante é texto livre.
				</span>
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

			{previewMode === "tabs" && mode === "preview" ? (
				<RichPreview value={value} labels={labels} />
			) : (
				<>
					{editorArea}
					{previewMode === "inline" ? (
						<div className="flex flex-col gap-1">
							<span className="text-muted-foreground text-xs font-medium">
								Prévia
							</span>
							<RichPreview value={value} labels={labels} />
						</div>
					) : null}
				</>
			)}

			<p className="text-muted-foreground text-xs">
				Campos aparecem como chips coloridos e são apagados por inteiro.
				Use <code className="bg-muted rounded px-1">**texto**</code>{" "}
				para negrito.
			</p>
		</div>
	);
}
