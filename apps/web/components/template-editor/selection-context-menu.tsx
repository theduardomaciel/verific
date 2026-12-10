"use client";

import {
	AlignCenterHorizontal,
	AlignCenterVertical,
	AlignEndHorizontal,
	AlignEndVertical,
	AlignStartHorizontal,
	AlignStartVertical,
	Copy,
	CopyPlus,
	Trash2,
	type LucideIcon,
} from "lucide-react";

import type { AlignAxis } from "@verific/document-editor";

import {
	ContextMenu,
	ContextMenuContent,
	ContextMenuItem,
	ContextMenuLabel,
	ContextMenuSeparator,
	ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { Kbd } from "@/components/ui/kbd";

const HORIZONTAL_ITEMS: Array<[AlignAxis, string, LucideIcon]> = [
	["left", "Esquerda", AlignStartVertical],
	["center-x", "Centro", AlignCenterVertical],
	["right", "Direita", AlignEndVertical],
];

const VERTICAL_ITEMS: Array<[AlignAxis, string, LucideIcon]> = [
	["top", "Topo", AlignStartHorizontal],
	["middle-y", "Meio", AlignCenterHorizontal],
	["bottom", "Base", AlignEndHorizontal],
];

function AlignGroup({
	title,
	items,
	onAlign,
}: {
	title: string;
	items: Array<[AlignAxis, string, LucideIcon]>;
	onAlign: (axis: AlignAxis) => void;
}) {
	return (
		<>
			<ContextMenuLabel>{title}</ContextMenuLabel>
			<div className="flex flex-col p-1">
				{items.map(([axis, label, Icon]) => (
					<ContextMenuItem key={axis} onSelect={() => onAlign(axis)}>
						<Icon className="size-4" />
						{label}
					</ContextMenuItem>
				))}
			</div>
		</>
	);
}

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
	const canAlign = Boolean(onAlign) && selectedCount > 1;
	return (
		<ContextMenu>
			<ContextMenuTrigger asChild>{children}</ContextMenuTrigger>
			<ContextMenuContent className="w-64">
				{canAlign && onAlign ? (
					<>
						<AlignGroup
							title="Alinhar horizontalmente"
							items={HORIZONTAL_ITEMS}
							onAlign={onAlign}
						/>
						<ContextMenuSeparator />
						<AlignGroup
							title="Alinhar verticalmente"
							items={VERTICAL_ITEMS}
							onAlign={onAlign}
						/>
						<ContextMenuSeparator />
					</>
				) : null}
				{onCopy ? (
					<ContextMenuItem disabled={!hasSelection} onSelect={onCopy}>
						<Copy className="size-4" />
						Copiar
						<Kbd className="ml-auto">Ctrl+C</Kbd>
					</ContextMenuItem>
				) : null}
				{onDuplicate ? (
					<ContextMenuItem
						disabled={!hasSelection}
						onSelect={onDuplicate}
					>
						<CopyPlus className="size-4" />
						Duplicar
						<Kbd className="ml-auto">Ctrl+D</Kbd>
					</ContextMenuItem>
				) : null}
				{onRemove ? (
					<ContextMenuItem
						variant="destructive"
						disabled={!hasSelection}
						onSelect={onRemove}
					>
						<Trash2 className="size-4" />
						Excluir
						<Kbd className="ml-auto">Delete</Kbd>
					</ContextMenuItem>
				) : null}
			</ContextMenuContent>
		</ContextMenu>
	);
}
