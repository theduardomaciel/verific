"use client";

import type { AlignAxis } from "@verific/document-editor";

import { Button } from "@/components/ui/button";

const ALIGN_ITEMS: Array<[AlignAxis, string]> = [
	["left", "Esquerda"],
	["center-x", "Centro"],
	["right", "Direita"],
	["top", "Topo"],
	["middle-y", "Meio"],
	["bottom", "Base"],
];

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
			<div className="flex flex-col gap-1">
				<span className="text-muted-foreground text-xs">Alinhar</span>
				<div className="grid grid-cols-3 gap-1">
					{ALIGN_ITEMS.map(([axis, label]) => (
						<Button
							key={axis}
							type="button"
							size="sm"
							variant="outline"
							className="h-7 px-1 text-xs"
							onClick={() => onAlign(axis)}
						>
							{label}
						</Button>
					))}
				</div>
			</div>
			<div className="flex flex-wrap gap-2">
				<Button size="sm" variant="outline" onClick={onCopy}>
					Copiar
				</Button>
				<Button size="sm" variant="outline" onClick={onDuplicate}>
					Duplicar
				</Button>
				<Button
					size="sm"
					variant="outline"
					className="text-destructive"
					onClick={onRemove}
				>
					Excluir
				</Button>
			</div>
		</div>
	);
}
