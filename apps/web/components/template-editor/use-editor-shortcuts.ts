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
	const element = target as HTMLElement | null;
	return Boolean(
		element?.closest(
			"input, textarea, select, [contenteditable='true'], [role='textbox']",
		),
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
			if (isTypingTarget(event.target)) return;
			const current = actionsRef.current;
			const mod = event.metaKey || event.ctrlKey;
			const key = event.key.toLowerCase();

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
