"use client";

import { useCallback, useState } from "react";

export interface DialogTargetController<T> {
	/** Item currently attached to the dialog, if any. */
	target: T | null;
	open: boolean;
	/** Selects an item and opens the dialog in one step. */
	openWith: (target: T) => void;
	/** Pass directly to `<Dialog onOpenChange>`. */
	onOpenChange: (open: boolean) => void;
	close: () => void;
}

/**
 * Controls a dialog that operates on a selected entity (reissue a
 * certificate, revoke a row, inspect an item, ...).
 *
 * The target is kept after closing so the dialog can finish its exit
 * animation with the same content; opening another item replaces it.
 *
 * ```tsx
 * const dialog = useDialogTarget<Certificate>();
 * // ...
 * <Button onClick={() => dialog.openWith(certificate)}>Reemitir</Button>
 * <ReissueDialog
 *   open={dialog.open}
 *   onOpenChange={dialog.onOpenChange}
 *   certificate={dialog.target}
 * />
 * ```
 */
export function useDialogTarget<T>(): DialogTargetController<T> {
	const [target, setTarget] = useState<T | null>(null);
	const [open, setOpen] = useState(false);

	const openWith = useCallback((value: T) => {
		setTarget(value);
		setOpen(true);
	}, []);

	const onOpenChange = useCallback((nextOpen: boolean) => {
		setOpen(nextOpen);
	}, []);

	const close = useCallback(() => setOpen(false), []);

	return { target, open, openWith, onOpenChange, close };
}
