"use client";

import { useEffect, useRef, useState } from "react";

export type AutosaveStatus = "saved" | "dirty" | "saving" | "error";

/**
 * Autosave com debounce e status explícito.
 * - `dirty` dispara o timer;
 * - `onSave` deve resolver quando persistir;
 * - evita salvamentos concorrentes em cascata (guarda `savingRef`).
 */
export function useAutosave(input: {
	dirty: boolean;
	delayMs?: number;
	onSave: () => Promise<unknown>;
	onSuccess?: () => void;
	onError?: (error: Error) => void;
}): AutosaveStatus {
	const [status, setStatus] = useState<AutosaveStatus>(
		input.dirty ? "dirty" : "saved",
	);
	const savingRef = useRef(false);
	const saveRef = useRef(input.onSave);
	saveRef.current = input.onSave;
	const successRef = useRef(input.onSuccess);
	successRef.current = input.onSuccess;
	const errorRef = useRef(input.onError);
	errorRef.current = input.onError;

	useEffect(() => {
		if (!input.dirty) {
			if (!savingRef.current) setStatus("saved");
			else setStatus("dirty");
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
					successRef.current?.();
					setStatus("saved");
				})
				.catch((error) => {
					savingRef.current = false;
					errorRef.current?.(
						error instanceof Error ? error : new Error(String(error)),
					);
					setStatus("error");
				});
		}, input.delayMs ?? 1200);
		return () => clearTimeout(timer);
		// oxlint-disable-next-line react-hooks/exhaustive-deps -- dirty + delay disparam; callbacks via refs.
	}, [input.dirty, input.delayMs]);

	return status;
}
