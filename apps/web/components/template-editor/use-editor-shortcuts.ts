"use client";

import { useEffect, useRef } from "react";

export interface EditorShortcutActions {
	undo?: () => void;
	redo?: () => void;
	copy?: () => void;
	paste?: () => void;
	duplicate?: () => void;
	remove?: () => void;
	selectAll?: () => void;
	escape?: () => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	return Boolean(
		target.closest(
			"input, textarea, select, [contenteditable='true'], [role='textbox']",
		),
	);
}

/**
 * Editors de texto rico são controlados pelo estado do layout; o undo
 * nativo do contenteditable não restaura os chips. Deixa o atalho global
 * cuidar de Ctrl+Z/Ctrl+Y nesses editores.
 */
function isRichTextTarget(target: EventTarget | null): boolean {
	if (!(target instanceof Element)) return false;
	return Boolean(
		target.closest("[contenteditable='true'], [role='textbox']"),
	);
}

/** Há texto de interface selecionado (fora de campos de digitação)? */
function hasNativeTextSelection(): boolean {
	if (typeof window === "undefined") return false;
	const selection = window.getSelection();
	const text = selection?.toString().trim();
	if (!text) return false;
	const anchor = selection?.anchorNode;
	const element =
		anchor instanceof Element ? anchor : (anchor?.parentElement ?? null);
	return !element?.closest(
		"input, textarea, select, [contenteditable='true'], [role='textbox']",
	);
}

/**
 * Atalhos compartilhados pelos editores de documento.
 * Digitação em campos de texto mantém o comportamento nativo.
 */
export function useEditorShortcuts(actions: EditorShortcutActions): void {
	const actionsRef = useRef(actions);
	useEffect(() => {
		actionsRef.current = actions;
	});

	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const mod = event.metaKey || event.ctrlKey;
			const key = event.key.toLowerCase();
			const undoRedo =
				mod && (key === "z" || (key === "y" && !event.shiftKey));
			if (
				isTypingTarget(event.target) &&
				!(undoRedo && isRichTextTarget(event.target))
			) {
				return;
			}
			const current = actionsRef.current;

			if (mod && key === "z") {
				event.preventDefault();
				if (event.shiftKey) current.redo?.();
				else current.undo?.();
				return;
			}
			if (mod && key === "y") {
				event.preventDefault();
				current.redo?.();
				return;
			}
			if (mod && key === "c") {
				// Texto nativo selecionado (fora de inputs): deixa o navegador
				// copiar sem sequestrar o atalho nem mostrar toast.
				if (hasNativeTextSelection()) return;
				event.preventDefault();
				current.copy?.();
				return;
			}
			if (mod && key === "v") {
				event.preventDefault();
				current.paste?.();
				return;
			}
			if (mod && key === "d") {
				event.preventDefault();
				current.duplicate?.();
				return;
			}
			if (mod && key === "a") {
				event.preventDefault();
				current.selectAll?.();
				return;
			}
			if (event.key === "Delete" || event.key === "Backspace") {
				event.preventDefault();
				current.remove?.();
				return;
			}
			if (event.key === "Escape") {
				current.escape?.();
			}
		};
		window.addEventListener("keydown", onKeyDown);
		return () => window.removeEventListener("keydown", onKeyDown);
	}, []);
}
