"use client";

import { useState } from "react";

import { Loader2, Mail } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

import { pluralize } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/react";

/**
 * Avisos de "certificados disponíveis" que ficaram para depois.
 *
 * Emitir sem avisar é uma escolha: a organização confere o PDF e só então manda
 * o e-mail. Este cartão fecha o ciclo — mostra quantas pessoas ainda não foram
 * avisadas no documento selecionado e envia em uma rodada, depois da
 * confirmação.
 *
 * O envio é idempotente por pessoa + lote de emissão, então repetir a rodada não
 * duplica e-mail: quem já recebeu fica de fora. Reenviar para quem já foi
 * avisado é o "avisar de novo" de cada linha da tabela.
 */
export function NotifyIssuedCard({
	projectId,
	filter,
}: {
	projectId: string;
	filter: {
		kind?: "participant" | "monitor" | "speaker";
		scope?: "event" | "activity" | "reception";
		activityId?: string;
	};
}) {
	const utils = trpc.useUtils();
	const [confirmOpen, setConfirmOpen] = useState(false);
	const pending = trpc.countPendingCertificateNotifications.useQuery(
		{ projectId, ...filter },
		{ refetchOnWindowFocus: false, placeholderData: (data) => data },
	);

	const notify = trpc.notifyIssuedCertificates.useMutation({
		onSuccess: async (result) => {
			setConfirmOpen(false);
			await Promise.all([
				utils.listCertificates.invalidate(),
				utils.countPendingCertificateNotifications.invalidate(),
			]);
			const withoutEmail =
				result.withoutEmail > 0
					? ` ${result.withoutEmail} sem e-mail cadastrado.`
					: "";
			toast.success(
				result.notified > 0
					? `Aviso enviado para ${result.notified} ${pluralize(result.notified, "pessoa", "pessoas")}.${withoutEmail}`
					: `Nenhum aviso novo.${withoutEmail}`,
			);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível avisar.");
		},
	});

	const counts = pending.data ?? { pending: 0, total: 0 };

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Mail className="h-4 w-4" />
					Avisar por e-mail
				</CardTitle>
				<CardDescription>
					O aviso de certificados disponíveis sai no momento da
					emissão, a não ser que ele seja desmarcado para conferir o
					PDF antes. O que ficou para depois aparece aqui.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-wrap items-end justify-between gap-4">
				<dl className="flex gap-6 text-sm">
					<div className="flex flex-col gap-0.5">
						<dt className="text-muted-foreground text-xs">
							Sem aviso
						</dt>
						<dd className="font-semibold tabular-nums">
							{counts.pending}{" "}
							{pluralize(counts.pending, "pessoa", "pessoas")}
						</dd>
					</div>
					<div className="flex flex-col gap-0.5">
						<dt className="text-muted-foreground text-xs">
							Emitidos no filtro
						</dt>
						<dd className="text-muted-foreground tabular-nums">
							{counts.total}{" "}
							{pluralize(counts.total, "pessoa", "pessoas")}
						</dd>
					</div>
				</dl>
				<Button
					disabled={counts.pending === 0 || notify.isPending}
					onClick={() => setConfirmOpen(true)}
				>
					{notify.isPending ? (
						<Loader2 className="animate-spin" />
					) : null}
					{counts.pending === 0
						? "Nada a avisar"
						: `Avisar ${counts.pending}`}
				</Button>
			</CardContent>

			<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
				<DialogContent className="sm:max-w-[480px]">
					<DialogHeader hasCloseButton>
						<DialogTitle>Enviar avisos</DialogTitle>
						<DialogDescription>
							{counts.pending}{" "}
							{pluralize(counts.pending, "pessoa", "pessoas")} que
							ainda não foi avisada. Quem já recebeu o aviso deste
							lote fica de fora: repetir a rodada não duplica
							e-mail.
						</DialogDescription>
					</DialogHeader>
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							disabled={notify.isPending}
							onClick={() => setConfirmOpen(false)}
						>
							Cancelar
						</Button>
						<Button
							type="button"
							disabled={notify.isPending}
							onClick={() =>
								notify.mutate({ projectId, ...filter })
							}
						>
							{notify.isPending ? (
								<Loader2 className="animate-spin" />
							) : null}
							Enviar agora
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
