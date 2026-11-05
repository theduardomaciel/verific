"use client";

import { useEffect, useMemo, useRef } from "react";

import { Bold, Check } from "lucide-react";

import { Button } from "@/components/ui/button";

import {
	serializeEditor,
	valueToHtml,
	type PlaceholderOption,
} from "./rich-text-editor";

/**
 * Editor de texto ancorado sobre o elemento no próprio canvas.
 *
 * Compartilha a serialização/chips do `RichTextEditor`, mas sem a barra
 * completa: o objetivo é corrigir o texto olhando para o layout real.
 */
export function InlineTextEditor({
	value,
	onChange,
	onClose,
	placeholders,
	style,
	minHeight,
	fontFamily,
	fontSize,
	fontWeight,
	lineHeight,
	color,
	textAlign,
	className,
}: {
	value: string;
	onChange: (value: string) => void;
	onClose: () => void;
	placeholders: PlaceholderOption[];
	/** Posição/tamanho em relação ao contêiner do canvas. */
	style?: React.CSSProperties;
	minHeight?: string;
	fontFamily: string;
	/** Tamanho em `cqw` (o contêiner do canvas define a largura). */
	fontSize: string;
	fontWeight: number;
	lineHeight: number;
	color: string;
	textAlign: "left" | "center" | "right";
	className?: string;
}) {
	const editorRef = useRef<HTMLDivElement | null>(null);
	const rootRef = useRef<HTMLDivElement | null>(null);
	const lastValueRef = useRef(value);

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

	// Conteúdo inicial + foco no fim.
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.innerHTML = html;
		editor.focus();
		const selection = window.getSelection();
		const range = document.createRange();
		range.selectNodeContents(editor);
		range.collapse(false);
		selection?.removeAllRanges();
		selection?.addRange(range);
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- conteúdo inicial apenas
	}, []);

	// Mudanças externas (undo, reset) refletem no DOM sem mexer no caret.
	useEffect(() => {
		const editor = editorRef.current;
		if (!editor) return;
		if (value === lastValueRef.current) return;
		lastValueRef.current = value;
		editor.innerHTML = html;
	}, [value, html]);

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

	const emitChange = () => {
		const editor = editorRef.current;
		if (!editor) return;
		const next = serializeEditor(editor);
		if (next === lastValueRef.current) return;
		lastValueRef.current = next;
		onChange(next);
	};

	const toggleBold = () => {
		const editor = editorRef.current;
		if (!editor) return;
		editor.focus();
		document.execCommand("styleWithCSS", false, "false");
		document.execCommand("bold", false);
		emitChange();
	};

	return (
		<div
			ref={rootRef}
			className={className}
			style={style}
			onPointerDown={(event) => event.stopPropagation()}
			onDoubleClick={(event) => event.stopPropagation()}
		>
			<div className="bg-background/95 absolute -top-9 left-0 flex items-center gap-1 rounded-md border px-1 py-0.5 shadow-sm">
				<Button
					type="button"
					size="sm"
					variant="ghost"
					className="h-6 px-1.5"
					aria-label="Negrito"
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
				role="textbox"
				aria-label="Editar texto no layout"
				aria-multiline
				tabIndex={0}
				contentEditable
				suppressContentEditableWarning
				spellCheck={false}
				className="w-full overflow-hidden rounded-sm ring-2 ring-blue-500/70 outline-none"
				style={{
					background: "rgba(255,255,255,0.82)",
					minHeight,
					fontFamily,
					fontSize,
					fontWeight,
					lineHeight,
					color,
					textAlign,
					whiteSpace: "pre-wrap",
					wordBreak: "break-word",
				}}
				onInput={emitChange}
				onKeyDown={(event) => {
					if (
						(event.metaKey || event.ctrlKey) &&
						event.key.toLowerCase() === "b"
					) {
						event.preventDefault();
						toggleBold();
						return;
					}
					if (event.key === "Escape") {
						event.preventDefault();
						onClose();
						return;
					}
					if (event.key === "Enter") {
						event.preventDefault();
						document.execCommand("insertLineBreak");
						emitChange();
					}
				}}
			/>
		</div>
	);
}
