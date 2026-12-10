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

import { Button } from "@/components/ui/button";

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

function AlignRow({
	title,
	items,
	onAlign,
}: {
	title: string;
	items: Array<[AlignAxis, string, LucideIcon]>;
	onAlign: (axis: AlignAxis) => void;
}) {
	return (
		<div className="flex flex-col gap-1">
			<span className="text-muted-foreground text-xs">{title}</span>
			<div className="grid grid-cols-3 gap-1">
				{items.map(([axis, label, Icon]) => (
					<Button
						key={axis}
						type="button"
						size="sm"
						variant="outline"
						className="h-7 gap-1 px-1 text-xs"
						onClick={() => onAlign(axis)}
					>
						<Icon className="size-3.5" />
						{label}
					</Button>
				))}
			</div>
		</div>
	);
}

export function MultiSelectionPanel({
	count,
	onAlign,
	onCopy,
	onDuplicate,
	onRemove,
}: {
	count: number;
	onAlign: (axis: AlignAxis) => void;
	onCopy: () => void;
	onDuplicate: () => void;
	onRemove: () => void;
}) {
	return (
		<div className="flex flex-col gap-3 border-t pt-3">
			<div className="flex items-center justify-between gap-2">
				<span className="text-sm font-medium">{count} elementos</span>
				<span className="text-muted-foreground text-xs">
					Shift+clique para ajustar
				</span>
			</div>
			<AlignRow
				title="Alinhar horizontalmente"
				items={HORIZONTAL_ITEMS}
				onAlign={onAlign}
			/>
			<AlignRow
				title="Alinhar verticalmente"
				items={VERTICAL_ITEMS}
				onAlign={onAlign}
			/>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" onClick={onCopy}>
					<Copy className="size-3.5" />
					Copiar
				</Button>
				<Button size="sm" variant="outline" onClick={onDuplicate}>
					<CopyPlus className="size-3.5" />
					Duplicar
				</Button>
				<Button
					size="sm"
					variant="outline"
					className="text-destructive"
					onClick={onRemove}
				>
					<Trash2 className="size-3.5" />
					Excluir
				</Button>
			</div>
		</div>
	);
}
