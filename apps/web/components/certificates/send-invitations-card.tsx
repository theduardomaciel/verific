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
import { Skeleton } from "@/components/ui/skeleton";

import { pluralize } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/react";

/**
 * Convite para o titular emitir o próprio certificado.
 *
 * O evento emite sob demanda, então a organização não emite nada daqui: ela
 * avisa quem já tem documento a emitir. Os números vêm da mesma conta da
 * rodada de verdade — a confirmação mostra o que vai sair antes de sair.
 */

function countLabel(count: number, singular: string, plural: string): string {
	return `${count} ${pluralize(count, singular, plural)}`;
}

interface Counts {
	eligible: number;
	alreadyIssued: number;
	ineligible: number;
}

function CountsList({ counts }: { counts: Counts }) {
	return (
		<ul className="flex flex-col gap-1 text-sm">
			<li>
				<strong>
					{countLabel(counts.eligible, "pessoa", "pessoas")}
				</strong>{" "}
				recebem o convite agora.
			</li>
			<li className="text-muted-foreground">
				{countLabel(counts.alreadyIssued, "pessoa", "pessoas")} já
				emitiram e não têm nada pendente.
			</li>
			<li className="text-muted-foreground">
				{countLabel(counts.ineligible, "pessoa", "pessoas")} não têm
				carga elegível.
			</li>
		</ul>
	);
}

export function SendInvitationsCard({ projectId }: { projectId: string }) {
	const utils = trpc.useUtils();
	const preview = trpc.getCertificateInvitationPreview.useQuery(
		{ projectId },
		{ refetchOnWindowFocus: false, retry: false },
	);
	const [confirmOpen, setConfirmOpen] = useState(false);

	const send = trpc.sendCertificateInvitations.useMutation({
		onSuccess: async (result) => {
			setConfirmOpen(false);
			await utils.getCertificateInvitationPreview.invalidate({
				projectId,
			});
			const withoutEmail =
				result.withoutEmail > 0
					? ` ${result.withoutEmail} sem e-mail cadastrado.`
					: "";
			toast.success(
				result.invited > 0
					? `Convite enviado para ${countLabel(result.invited, "pessoa", "pessoas")}.${withoutEmail}`
					: `Nenhum convite enviado.${withoutEmail}`,
			);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível convidar.");
		},
	});

	if (preview.isPending) {
		return <Skeleton className="h-40 w-full" />;
	}
	if (preview.isError) {
		return (
			<Card>
				<CardContent className="text-muted-foreground p-6 text-sm">
					{preview.error.message}
				</CardContent>
			</Card>
		);
	}

	const counts = preview.data.counts;

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Mail className="h-4 w-4" />
					Convidar participantes
				</CardTitle>
				<CardDescription>
					Neste evento o certificado é emitido pelo próprio
					participante. O convite avisa quem já pode emitir e leva
					direto à página de certificados. Cada rodada é única:
					convidar de novo depois de corrigir presenças alcança as
					pessoas outra vez, sem mandar duas cópias na mesma rodada.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				<CountsList counts={counts} />
				<p className="text-muted-foreground text-xs">
					Quem não recebe o convite continua podendo emitir — o
					convite é um aviso, não uma permissão.
				</p>
				<div className="flex justify-end">
					<Button
						disabled={counts.eligible === 0 || send.isPending}
						onClick={() => setConfirmOpen(true)}
					>
						{counts.eligible === 0 ? "Nada a convidar" : "Convidar"}
					</Button>
				</div>
			</CardContent>

			<Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
				<DialogContent className="sm:max-w-[480px]">
					<DialogHeader hasCloseButton>
						<DialogTitle>Enviar convites</DialogTitle>
						<DialogDescription>
							Um e-mail por pessoa, com os documentos que ela pode
							emitir. O envio respeita a cota diária de e-mails do
							evento; o que passar do limite fica na fila.
						</DialogDescription>
					</DialogHeader>
					<CountsList counts={counts} />
					<DialogFooter>
						<Button
							type="button"
							variant="outline"
							onClick={() => setConfirmOpen(false)}
							disabled={send.isPending}
						>
							Cancelar
						</Button>
						<Button
							type="button"
							onClick={() => send.mutate({ projectId })}
							disabled={send.isPending}
						>
							{send.isPending ? (
								<Loader2 className="animate-spin" />
							) : null}
							{send.isPending ? "Enviando…" : "Enviar agora"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>
		</Card>
	);
}
