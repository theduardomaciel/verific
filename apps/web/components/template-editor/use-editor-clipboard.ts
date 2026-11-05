"use client";

import { useRef } from "react";

/**
 * Clipboard interno de elementos de documento. Compartilhado entre os
 * editores de certificado e de crachá; cada um define como clonar/inserir.
 */
export function useEditorClipboard<T>(options: {
	clone: (item: T, index: number) => T;
	onInsert: (items: T[]) => void;
	onCopy?: (count: number) => void;
}) {
	const clipboard = useRef<T[]>([]);

	const copy = (items: T[]) => {
		if (items.length === 0) return;
		clipboard.current = items.map((item) => structuredClone(item));
		options.onCopy?.(items.length);
	};

	const paste = () => {
		if (clipboard.current.length === 0) return;
		options.onInsert(
			clipboard.current.map((item, index) => options.clone(item, index)),
		);
	};

	const duplicate = (items: T[]) => {
		if (items.length === 0) return;
		options.onInsert(
			items.map((item, index) => options.clone(item, index)),
		);
	};

	return { copy, paste, duplicate };
}
