"use client";

import { Redo2, RotateCcw, Save, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { AutosaveStatus } from "./use-autosave";

export function EditorToolbar(input: {
	canUndo: boolean;
	canRedo: boolean;
	onUndo: () => void;
	onRedo: () => void;
	onReset: () => void;
	onSave: () => void;
	saving: boolean;
	autosaveStatus: AutosaveStatus;
	extra?: React.ReactNode;
}) {
	return (
		<div className="bg-background/90 sticky top-0 z-50 -mx-2 flex flex-wrap items-center gap-2 border-b px-2 py-2 backdrop-blur">
			<Button
				size="sm"
				variant="outline"
				onClick={input.onUndo}
				disabled={!input.canUndo}
			>
				<Undo2 className="size-4" /> Desfazer
			</Button>
			<Button
				size="sm"
				variant="outline"
				onClick={input.onRedo}
				disabled={!input.canRedo}
			>
				<Redo2 className="size-4" /> Refazer
			</Button>
			<Button size="sm" variant="outline" onClick={input.onReset}>
				<RotateCcw className="size-4" /> Padrão
			</Button>
			<Button size="sm" onClick={input.onSave} disabled={input.saving}>
				<Save className="size-4" />{" "}
				{input.saving ? "Salvando…" : "Salvar"}
			</Button>
			<span className="text-muted-foreground ml-auto text-xs">
				{input.autosaveStatus === "saving"
					? "Salvando…"
					: input.autosaveStatus === "dirty"
						? "Alterações não salvas…"
						: input.autosaveStatus === "error"
							? "Falha ao salvar"
							: "Salvo"}
			</span>
			{input.extra}
		</div>
	);
}
