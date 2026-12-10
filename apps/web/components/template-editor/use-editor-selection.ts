"use client";

import { useCallback, useMemo, useState } from "react";

export interface EditorSelectionApi {
	selectedIds: string[];
	selectedId: string | null;
	isSelected: (id: string) => boolean;
	select: (id: string | null, additive?: boolean) => void;
	selectAll: (ids: string[]) => void;
	remove: (id: string) => void;
	clear: () => void;
	set: (ids: string[]) => void;
}

/**
 * Seleção compartilhada pelos editores de documento.
 * `selectedId` é o foco único (painel de propriedades, alças de resize);
 * `selectedIds` permite marcar vários para mover/alinha/copiar.
 */
export function useEditorSelection(
	initialIds: string[] = [],
): EditorSelectionApi {
	const [selectedIds, setSelectedIds] = useState<string[]>(initialIds);
	const selectedId = selectedIds.length === 1 ? selectedIds[0]! : null;

	const isSelected = useCallback(
		(id: string) => selectedIds.includes(id),
		[selectedIds],
	);

	const select = useCallback((id: string | null, additive = false) => {
		if (!id) {
			setSelectedIds([]);
			return;
		}
		if (!additive) {
			setSelectedIds([id]);
			return;
		}
		setSelectedIds((current) =>
			current.includes(id)
				? current.filter((item) => item !== id)
				: [...current, id],
		);
	}, []);

	const selectAll = useCallback((ids: string[]) => {
		setSelectedIds([...new Set(ids)]);
	}, []);

	const remove = useCallback((id: string) => {
		setSelectedIds((current) => current.filter((item) => item !== id));
	}, []);

	const clear = useCallback(() => setSelectedIds([]), []);

	return useMemo(
		() => ({
			selectedIds,
			selectedId,
			isSelected,
			select,
			selectAll,
			remove,
			clear,
			set: setSelectedIds,
		}),
		[selectedIds, selectedId, isSelected, select, selectAll, remove, clear],
	);
}
