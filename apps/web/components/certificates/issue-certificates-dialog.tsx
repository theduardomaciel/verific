"use client";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

import { pluralize } from "@/lib/i18n";

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Quantas pessoas esta emissão alcança. */
	count: number;
	/** Documento emitido, em texto: "o certificado do total do evento". */
	documentLabel: string;
	notify: boolean;
	onNotifyChange: (notify: boolean) => void;
	/**
	 * Emitir o total fecha as outras opções para quem recebe; a confirmação
	 * existe para a organização dizer que sabe disso antes de gerar.
	 */
	requiresClosureAcknowledgement: boolean;
	closureAcknowledged: boolean;
	onClosureAcknowledgedChange: (acknowledged: boolean) => void;
	isPending?: boolean;
	onConfirm: () => void;
}

/**
 * Confirmação da emissão de certificados.
 *
 * A emissão não volta atrás e gera e-mail para o titular, então as duas
 * decisões que pesam nela ficam juntas, no momento em que a organização aperta
 * o botão: avisar (ou não) na hora, e assumir que o total fecha as outras
 * opções para quem recebe.
 */
export function IssueCertificatesDialog({
	open,
	onOpenChange,
	count,
	documentLabel,
	notify,
	onNotifyChange,
	requiresClosureAcknowledgement,
	closureAcknowledged,
	onClosureAcknowledgedChange,
	isPending = false,
	onConfirm,
}: Props) {
	const blocked = requiresClosureAcknowledgement && !closureAcknowledged;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader hasCloseButton>
					<DialogTitle>Emitir certificados</DialogTitle>
					<DialogDescription>
						{count}{" "}
						{pluralize(count, "pessoa recebe", "pessoas recebem")}{" "}
						{documentLabel}.
					</DialogDescription>
				</DialogHeader>

				<div className="flex flex-col gap-4">
					<div className="flex items-start gap-3">
						<Switch
							id="issue-notify"
							disabled={isPending}
							checked={notify}
							onCheckedChange={onNotifyChange}
						/>
						<div className="flex flex-col gap-1">
							<Label htmlFor="issue-notify">
								Avisar por e-mail ao emitir
							</Label>
							<p className="text-muted-foreground text-xs">
								Desmarque para conferir o PDF antes de mandar. O
								aviso fica pendente na aba Notificações.
							</p>
						</div>
					</div>

					{requiresClosureAcknowledgement ? (
						<div className="border-warning/40 bg-warning/5 flex items-start gap-3 rounded-md border p-3">
							<Checkbox
								id="issue-closure"
								disabled={isPending}
								checked={closureAcknowledged}
								onCheckedChange={(checked) =>
									onClosureAcknowledgedChange(
										checked === true,
									)
								}
							/>
							<Label
								htmlFor="issue-closure"
								className="text-sm leading-snug font-normal"
							>
								Após a emissão do total, a pessoa não poderá
								emitir os certificados de atividades individuais
								nem o de participação no evento.
							</Label>
						</div>
					) : null}
				</div>

				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={isPending}
					>
						Cancelar
					</Button>
					<Button
						type="button"
						disabled={isPending || blocked}
						onClick={onConfirm}
					>
						{isPending ? (
							<Loader2 className="animate-spin" />
						) : null}
						{isPending
							? "Emitindo…"
							: `Emitir ${count} ${pluralize(count, "certificado", "certificados")}`}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
