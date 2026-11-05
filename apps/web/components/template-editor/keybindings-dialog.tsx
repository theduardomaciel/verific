"use client";

import { Keyboard } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import { Kbd, KbdGroup } from "@/components/ui/kbd";

const SHORTCUTS: Array<{ keys: string; action: string }> = [
	{ keys: "Shift + clique", action: "Adicionar/remover elemento da seleção" },
	{ keys: "Setas", action: "Mover elementos selecionados" },
	{ keys: "Shift + setas", action: "Mover em passos maiores" },
	{ keys: "Delete / Backspace", action: "Excluir elementos selecionados" },
	{ keys: "Ctrl/Cmd + Z", action: "Desfazer" },
	{ keys: "Ctrl/Cmd + Shift + Z", action: "Refazer" },
	{ keys: "Ctrl/Cmd + Y", action: "Refazer" },
	{ keys: "Ctrl/Cmd + C", action: "Copiar elementos selecionados" },
	{ keys: "Ctrl/Cmd + V", action: "Colar elementos copiados" },
	{ keys: "Ctrl/Cmd + D", action: "Duplicar elementos selecionados" },
	{ keys: "Ctrl/Cmd + A", action: "Selecionar todos os elementos" },
	{ keys: "Esc", action: "Limpar seleção / fechar sugestões" },
	{ keys: "Botão direito", action: "Menu de alinhamento e ações" },
];

export function KeybindingsDialog({
	trigger,
	title = "Atalhos do editor",
	extraShortcuts = [],
}: {
	trigger?: React.ReactNode;
	title?: string;
	extraShortcuts?: Array<{ keys: string; action: string }>;
}) {
	return (
		<Dialog>
			<DialogTrigger asChild>
				{trigger ?? (
					<Button variant="outline" size="sm">
						<Keyboard className="mr-2 size-4" />
						Atalhos
					</Button>
				)}
			</DialogTrigger>
			<DialogContent className="sm:max-w-lg">
				<DialogHeader>
					<DialogTitle>{title}</DialogTitle>
					<DialogDescription>
						Funcionam fora dos campos de texto; dentro deles o
						comportamento nativo continua valendo.
					</DialogDescription>
				</DialogHeader>
				<div className="flex flex-col divide-y rounded-md border">
					{[...SHORTCUTS, ...extraShortcuts].map((shortcut) => (
						<div
							key={shortcut.keys}
							className="flex items-center justify-between gap-4 px-3 py-2 text-sm"
						>
							<KbdGroup>
								{shortcut.keys.split(" + ").map((part) => (
									<Kbd key={part} className="font-mono">
										{part}
									</Kbd>
								))}
							</KbdGroup>
							<span className="text-muted-foreground text-right">
								{shortcut.action}
							</span>
						</div>
					))}
				</div>
			</DialogContent>
		</Dialog>
	);
}
