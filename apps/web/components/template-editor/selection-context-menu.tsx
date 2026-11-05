"use client";

import type { AlignAxis } from "@verific/document-editor";

import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuShortcut,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";

const ALIGN_ITEMS: Array<[AlignAxis, string]> = [
	["left", "Esq."],
	["center-x", "Centro"],
	["right", "Dir."],
	["top", "Topo"],
	["middle-y", "Meio"],
	["bottom", "Base"],
];

export function SelectionContextMenu({
	children,
	selectedCount,
	onAlign,
	onCopy,
	onDuplicate,
	onRemove,
}: {
	children: React.ReactNode;
	selectedCount: number;
	/** Omitir quando o editor não oferece alinhamento. */
	onAlign?: (axis: AlignAxis) => void;
	onCopy?: () => void;
	onDuplicate?: () => void;
	onRemove?: () => void;
}) {
	const hasSelection = selectedCount > 0;
	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
			<ContextMenuContent className="w-64">
				{onAlign ? (
					<>
						<ContextMenuLabel>
							{selectedCount > 1
								? `Alinhar ${selectedCount} elementos`
								: "Alinhamento (selecione 2+)"}
						</ContextMenuLabel>
						<div className="grid grid-cols-3 gap-1 p-1">
							{ALIGN_ITEMS.map(([axis, label]) => (
								<ContextMenuItem
									key={axis}
									disabled={selectedCount < 2}
									onSelect={() => onAlign(axis)}
									className="justify-center"
								>
									{label}
								</ContextMenuItem>
							))}
						</div>
						<ContextMenuSeparator />
					</>
				) : null}
				{onCopy ? (
					<ContextMenuItem disabled={!hasSelection} onSelect={onCopy}>
						Copiar
						<ContextMenuShortcut>Ctrl+C</ContextMenuShortcut>
					</ContextMenuItem>
				) : null}
				{onDuplicate ? (
					<ContextMenuItem
						disabled={!hasSelection}
						onSelect={onDuplicate}
					>
						Duplicar
						<ContextMenuShortcut>Ctrl+D</ContextMenuShortcut>
					</ContextMenuItem>
				) : null}
				{onRemove ? (
					<ContextMenuItem
						variant="destructive"
						disabled={!hasSelection}
						onSelect={onRemove}
					>
						Excluir
						<ContextMenuShortcut>Delete</ContextMenuShortcut>
					</ContextMenuItem>
				) : null}
			</ContextMenuContent>
		</ContextMenu>
	);
}
