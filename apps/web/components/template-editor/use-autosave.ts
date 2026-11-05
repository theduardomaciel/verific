"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type AutosaveStatus = "saved" | "dirty" | "saving" | "error";

export interface AutosaveState {
	status: AutosaveStatus;
	lastSavedAt: Date | null;
	/** Marca um salvamento manual (fora do autosave) como concluído. */
	markSaved: () => void;
}

/**
 * Autosave com debounce e status explícito.
 * - `dirty`/`revision` disparam o timer (revision permite reagendar após
 *   uma falha sem exigir que o usuário altere algo de novo);
 * - `onSave` deve resolver quando persistir;
 * - evita salvamentos concorrentes em cascata (guarda `savingRef`);
 * - devolve `lastSavedAt` para a UI mostrar "Salvo há X minutos".
 */
export function useAutosave(input: {
	dirty: boolean;
	revision?: number;
	delayMs?: number;
	initialSavedAt?: Date | null;
	onSave: () => Promise<unknown>;
	onSuccess?: () => void;
	onError?: (error: Error) => void;
}): AutosaveState {
	const [status, setStatus] = useState<AutosaveStatus>(
		input.dirty ? "dirty" : "saved",
	);
	const [lastSavedAt, setLastSavedAt] = useState<Date | null>(
		input.initialSavedAt ?? null,
	);
	const savingRef = useRef(false);
	const saveRef = useRef(input.onSave);
	saveRef.current = input.onSave;
	const successRef = useRef(input.onSuccess);
	successRef.current = input.onSuccess;
	const errorRef = useRef(input.onError);
	errorRef.current = input.onError;
	const markSaved = useCallback(() => setLastSavedAt(new Date()), []);

	useEffect(() => {
		if (!input.dirty) {
			if (!savingRef.current) setStatus("saved");
			return;
		}
		setStatus(savingRef.current ? "saving" : "dirty");
		const timer = setTimeout(() => {
			if (savingRef.current) return;
			savingRef.current = true;
			setStatus("saving");
			void saveRef
				.current()
				.then(() => {
					savingRef.current = false;
					setLastSavedAt(new Date());
					successRef.current?.();
					setStatus("saved");
				})
				.catch((error) => {
					savingRef.current = false;
					errorRef.current?.(
						error instanceof Error
							? error
							: new Error(String(error)),
					);
					setStatus("error");
				});
		}, input.delayMs ?? 30_000);
		return () => clearTimeout(timer);
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- revision/dirty/delay disparam; callbacks via refs.
	}, [input.dirty, input.revision, input.delayMs]);

	return { status, lastSavedAt, markSaved };
}
