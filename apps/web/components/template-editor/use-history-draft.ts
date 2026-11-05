"use client";

import { useCallback, useRef, useState } from "react";

export interface HistoryDraftApi<T> {
	draft: T;
	commit: (next: T) => void;
	patch: (fn: (draft: T) => void, pushHistory?: boolean) => void;
	undo: () => void;
	redo: () => void;
	reset: (next: T) => void;
	canUndo: boolean;
	canRedo: boolean;
}

const clone = <T,>(value: T): T => structuredClone(value) as T;

/**
 * Histórico genérico (undo/redo) para editores de template.
 * Mesma semântica do editor de crachás, extraída para base compartilhada:
 * - `patch(fn, true)` empilha histórico antes de aplicar;
 * - arrastos contínuos devem empilhar uma única vez (primeiro movimento);
 * - `commit` aplica sem empilhar (usado por drag em andamento).
 */
export function useHistoryDraft<T>(initial: T): HistoryDraftApi<T> {
	const [draft, setDraft] = useState<T>(() => clone(initial));
	const draftRef = useRef<T>(draft);
	const past = useRef<T[]>([]);
	const future = useRef<T[]>([]);
	const [depths, setDepths] = useState({ undo: 0, redo: 0 });

	const commit = useCallback((next: T) => {
		draftRef.current = next;
		setDraft(next);
	}, []);

	const patch = useCallback(
		(fn: (draft: T) => void, pushHistory = false) => {
			const prev = draftRef.current;
			if (pushHistory) {
				past.current.push(clone(prev));
				if (past.current.length > 50) past.current.shift();
				future.current = [];
			}
			const next = clone(prev);
			fn(next);
			commit(next);
			if (pushHistory) {
				setDepths({ undo: past.current.length, redo: 0 });
			}
		},
		[commit],
	);

	const undo = useCallback(() => {
		const prev = past.current.pop();
		if (!prev) return;
		future.current.push(clone(draftRef.current));
		commit(prev);
		setDepths({ undo: past.current.length, redo: future.current.length });
	}, [commit]);

	const redo = useCallback(() => {
		const next = future.current.pop();
		if (!next) return;
		past.current.push(clone(draftRef.current));
		commit(next);
		setDepths({ undo: past.current.length, redo: future.current.length });
	}, [commit]);

	const reset = useCallback(
		(next: T) => {
			past.current.push(clone(draftRef.current));
			future.current = [];
			commit(clone(next));
			setDepths({ undo: past.current.length, redo: 0 });
		},
		[commit],
	);

	return {
		draft,
		commit,
		patch,
		undo,
		redo,
		reset,
		canUndo: depths.undo > 0,
		canRedo: depths.redo > 0,
	};
}
