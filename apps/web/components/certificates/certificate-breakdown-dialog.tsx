"use client";

import type { WorkloadBreakdownLine } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

export interface CertificateBreakdownTarget {
	id: string;
	holderName: string;
	/** "Certificado geral do evento" ou o nome da atividade. */
	context: string;
	totalMinutes: number;
	/** Definido quando a organização ajustou a carga manualmente. */
	adjustedMinutes?: number;
	lines: WorkloadBreakdownLine[];
	notCounted?: ReadonlyArray<{ title: string; workloadMinutes: number }>;
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	target: CertificateBreakdownTarget | null;
}

/**
 * Detalhamento da carga em diálogo, em vez de `<details>` na tabela:
 * a linha não cresce ao abrir e não desloca as demais.
 */
export function CertificateBreakdownDialog({
	open,
	onOpenChange,
	target,
}: Props) {
	if (!target) return null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader hasCloseButton>
					<DialogTitle>Como a carga foi calculada</DialogTitle>
					<DialogDescription>
						{target.holderName} · {target.context}
					</DialogDescription>
				</DialogHeader>

				<div className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
					<span className="text-sm font-medium">Carga horária</span>
					<span className="text-sm font-semibold tabular-nums">
						{formatWorkloadMinutes(target.totalMinutes)}
					</span>
				</div>

				{target.adjustedMinutes !== undefined ? (
					<p className="text-muted-foreground text-xs">
						Total ajustado manualmente na emissão para{" "}
						{formatWorkloadMinutes(target.adjustedMinutes)}.
					</p>
				) : null}

				{target.lines.length > 0 ? (
					<ul className="flex max-h-[45svh] flex-col gap-1.5 overflow-y-auto pr-1">
						{target.lines.map((line) => (
							<li
								key={line.key}
								className="flex items-start justify-between gap-4 text-sm"
							>
								<span className="min-w-0">
									{line.label}
									{line.meta ? (
										<span className="text-muted-foreground">
											{" "}
											· {line.meta}
										</span>
									) : null}
								</span>
								<span className="shrink-0 tabular-nums">
									{formatWorkloadMinutes(line.minutes)}
								</span>
							</li>
						))}
					</ul>
				) : (
					<p className="text-muted-foreground text-sm">
						Sem detalhamento registrado para esta carga.
					</p>
				)}

				{target.notCounted && target.notCounted.length > 0 ? (
					<div className="flex flex-col gap-1 border-t pt-3">
						<span className="text-sm font-medium">
							Inscritas sem presença (não contam)
						</span>
						<ul className="text-muted-foreground flex flex-col gap-0.5 text-xs">
							{target.notCounted.map((activity) => (
								<li key={activity.title}>
									{activity.title} —{" "}
									{formatWorkloadMinutes(
										activity.workloadMinutes,
									)}
								</li>
							))}
						</ul>
					</div>
				) : null}

				<DialogFooter>
					<DialogClose asChild>
						<Button variant="outline">Fechar</Button>
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
