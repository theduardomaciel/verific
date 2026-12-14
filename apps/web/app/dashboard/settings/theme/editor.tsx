"use client";

import { useEffect, useMemo, useState } from "react";

import { Eye, RotateCcw, Save } from "lucide-react";
import { toast } from "sonner";

import { DEFAULT_THEME, type EventTheme } from "@verific/drizzle/theme";
import type { FontRole } from "@verific/fonts";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { revalidateProjectTheme } from "@/lib/theme/actions";
import { bestOnColor, contrastRatio } from "@/lib/theme/resolve";
import { trpc } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

import { ThemeControls } from "./controls";
import { ThemePreview } from "./preview";

import type { FontHoverHint } from "./font-picker-utils";

interface ThemeEditorProps {
	projectId: string;
	projectUrl: string;
	projectName: string;
	initial: EventTheme;
}

export function ThemeEditor({
	projectId,
	projectUrl,
	projectName,
	initial,
}: ThemeEditorProps) {
	const [draft, setDraft] = useState<EventTheme>(initial);
	const [fontHints, setFontHints] = useState<
		Record<FontRole, FontHoverHint | null>
	>({ heading: null, subtitle: null, body: null });
	const [mobileView, setMobileView] = useState<"controls" | "preview">(
		"controls",
	);
	const utils = trpc.useUtils();
	const saveMutation = trpc.updateProject.useMutation();

	const dirty = useMemo(
		() => JSON.stringify(draft) !== JSON.stringify(initial),
		[draft, initial],
	);

	useEffect(() => {
		if (!dirty) return;
		function onBeforeUnload(e: BeforeUnloadEvent) {
			e.preventDefault();
		}
		window.addEventListener("beforeunload", onBeforeUnload);
		return () => window.removeEventListener("beforeunload", onBeforeUnload);
	}, [dirty]);

	const contrast = useMemo(() => {
		// Texto sobre as cores é sempre o de melhor contraste (derivado no
		// servidor); o bloqueio só dispara quando nem ele atinge AA.
		const onPrimary = bestOnColor(draft.primary);
		const onSecondary = bestOnColor(draft.secondary);
		return {
			primary: {
				fg: onPrimary,
				ratio: contrastRatio(onPrimary, draft.primary),
			},
			secondary: {
				fg: onSecondary,
				ratio: contrastRatio(onSecondary, draft.secondary),
			},
		};
	}, [draft]);

	const blocked =
		contrast.primary.ratio < 4.5 || contrast.secondary.ratio < 4.5;

	function patch(p: Partial<EventTheme>) {
		setDraft((d) => ({ ...d, ...p }));
	}

	async function fixContrast() {
		patch({
			primary: DEFAULT_THEME.primary,
			secondary: DEFAULT_THEME.secondary,
		});
		toast.success("Cores ajustadas para o padrão com bom contraste!");
	}

	async function onSave() {
		if (blocked) return;
		try {
			await saveMutation.mutateAsync({ id: projectId, theme: draft });
			await revalidateProjectTheme(projectUrl);
			void utils.getProject.invalidate();
			toast.success("Tema aplicado! As páginas já foram atualizadas.");
		} catch (error) {
			// Mesmo motivo do formulário de marca: a mensagem do servidor diz
			// o que fazer (desarquivar), o genérico não.
			toast.error(
				error instanceof Error ? error.message : "Erro ao salvar tema.",
			);
		}
	}

	return (
		<div className="mb-6 flex flex-col gap-4">
			{/* Barra de ações fixa: salvar/descartar sempre à mão */}
			<div className="bg-background/90 sticky top-0 z-30 -mx-1 flex flex-wrap items-center justify-between gap-2 px-1 py-2 backdrop-blur">
				<div>
					<h2 className="text-xl font-bold">Tema do evento</h2>
					<p className="text-muted-foreground text-sm">
						{dirty
							? "Alterações não salvas."
							: "Salvar aplica na hora, sem rascunho."}
					</p>
				</div>
				<div className="flex gap-2">
					<Button
						variant="outline"
						size="sm"
						disabled={!dirty}
						onClick={() => setDraft(initial)}
					>
						<RotateCcw className="mr-2 h-4 w-4" />
						Descartar
					</Button>
					<Button
						size="sm"
						disabled={!dirty || blocked || saveMutation.isPending}
						onClick={() => void onSave()}
					>
						<Save className="mr-2 h-4 w-4" />
						{saveMutation.isPending ? "Salvando…" : "Salvar tema"}
					</Button>
				</div>
			</div>

			{blocked && (
				<Card className="border-destructive flex flex-col gap-2 border p-4 text-sm md:flex-row md:items-center md:justify-between">
					<p>
						Mesmo o melhor texto (claro/escuro) não atinge AA (4.5):
						primária {contrast.primary.ratio.toFixed(2)} ·
						secundária {contrast.secondary.ratio.toFixed(2)}. Ajuste
						as cores ou restaure o padrão.
					</p>
					<Button
						size="sm"
						variant="outline"
						onClick={() => void fixContrast()}
					>
						Restaurar cores padrão
					</Button>
				</Card>
			)}

			{/* Mobile: alterna entre Editar e Prévia (no desktop mostra os dois) */}
			<Tabs
				value={mobileView}
				onValueChange={(v) =>
					setMobileView(v as "controls" | "preview")
				}
				className="xl:hidden"
			>
				<TabsList className="grid w-full grid-cols-2">
					<TabsTrigger value="controls">Editar</TabsTrigger>
					<TabsTrigger value="preview">Prévia</TabsTrigger>
				</TabsList>
			</Tabs>

			<div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(320px,400px)_minmax(0,1fr)]">
				<div
					className={cn(
						"rounded-xl border px-4",
						"xl:sticky xl:top-16 xl:block xl:max-h-[calc(100dvh-6rem)] xl:overflow-y-auto",
						mobileView === "controls" ? "block" : "hidden",
					)}
				>
					<ThemeControls
						draft={draft}
						patch={patch}
						contrast={contrast}
						onFontHover={(role, hint) =>
							setFontHints((hints) => ({
								...hints,
								[role]: hint,
							}))
						}
					/>
				</div>

				<div
					className={cn(
						"min-w-0 xl:sticky xl:top-16 xl:block",
						mobileView === "preview" ? "block" : "hidden",
					)}
				>
					<ThemePreview
						draft={draft}
						projectName={projectName}
						fontHints={fontHints}
					/>
				</div>
			</div>

			{mobileView === "controls" && (
				<Button
					type="button"
					onClick={() => setMobileView("preview")}
					className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 shadow-lg xl:hidden"
				>
					<Eye className="mr-2 h-4 w-4" />
					Ver prévia
				</Button>
			)}
		</div>
	);
}
