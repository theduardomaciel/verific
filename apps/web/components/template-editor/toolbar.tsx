"use client";

import { useEffect, useState } from "react";

import { Redo2, RotateCcw, Save, Undo2 } from "lucide-react";

import { Button } from "@/components/ui/button";

import type { AutosaveStatus } from "./use-autosave";

function relativeLabel(lastSavedAt: Date | null, now: number): string {
	if (!lastSavedAt) return "Ainda não salvo";
	const diff = Math.max(0, now - lastSavedAt.getTime());
	if (diff < 60_000) return "Salvo há menos de 1 minuto";
	const minutes = Math.floor(diff / 60_000);
	if (minutes < 60) {
		return `Salvo há ${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
	}
	const hours = Math.floor(minutes / 60);
	if (hours < 24) {
		return `Salvo há ${hours} ${hours === 1 ? "hora" : "horas"}`;
	}
	const days = Math.floor(hours / 24);
	return `Salvo há ${days} ${days === 1 ? "dia" : "dias"}`;
}

function SavedAgo({ lastSavedAt }: { lastSavedAt: Date | null }) {
	const [now, setNow] = useState(() => Date.now());
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 30_000);
		return () => clearInterval(timer);
	}, []);
	return <>{relativeLabel(lastSavedAt, now)}</>;
}

export function EditorToolbar(input: {
	canUndo: boolean;
	canRedo: boolean;
	onUndo: () => void;
	onRedo: () => void;
	onReset: () => void;
	onSave: () => void;
	saving: boolean;
	autosaveStatus: AutosaveStatus;
	lastSavedAt: Date | null;
	extra?: React.ReactNode;
}) {
	return (
		<div className="bg-background/90 sticky top-0 z-50 -mx-2 flex flex-wrap items-center gap-2 border-b px-2 py-2 backdrop-blur">
			<Button
				size="sm"
				variant="outline"
				onClick={input.onUndo}
				disabled={!input.canUndo}
				title="Desfazer (Ctrl+Z)"
			>
				<Undo2 className="size-4" /> Desfazer
			</Button>
			<Button
				size="sm"
				variant="outline"
				onClick={input.onRedo}
				disabled={!input.canRedo}
				title="Refazer (Ctrl+Shift+Z / Ctrl+Y)"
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
			<span
				className="text-muted-foreground ml-auto text-xs"
				suppressHydrationWarning
			>
				{input.autosaveStatus === "saving" ? (
					"Salvando…"
				) : input.autosaveStatus === "dirty" ? (
					"Alterações não salvas…"
				) : input.autosaveStatus === "error" ? (
					"Falha ao salvar"
				) : (
					<SavedAgo
						key={input.lastSavedAt?.toISOString() ?? "never"}
						lastSavedAt={input.lastSavedAt}
					/>
				)}
			</span>
			{input.extra}
		</div>
	);
}
