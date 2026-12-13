"use client";

import Link from "next/link";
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
		<dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
			<div className="flex flex-col gap-0.5">
				<dt className="text-muted-foreground text-xs">
					Recebem o convite agora
				</dt>
				<dd className="font-semibold tabular-nums">
					{countLabel(counts.eligible, "pessoa", "pessoas")}
				</dd>
			</div>
			<div className="flex flex-col gap-0.5">
				<dt className="text-muted-foreground text-xs">Já emitiram</dt>
				<dd className="text-muted-foreground tabular-nums">
					{countLabel(counts.alreadyIssued, "pessoa", "pessoas")}
				</dd>
			</div>
			<div className="flex flex-col gap-0.5">
				<dt className="text-muted-foreground text-xs">
					Sem carga elegível
				</dt>
				<dd className="text-muted-foreground tabular-nums">
					{countLabel(counts.ineligible, "pessoa", "pessoas")}
				</dd>
			</div>
		</dl>
	);
}

export function SendInvitationsCard({
	projectId,
	issuanceMode,
}: {
	projectId: string;
	/** `undefined` enquanto a configuração do evento carrega. */
	issuanceMode?: "organizer" | "on_demand";
}) {
	const utils = trpc.useUtils();
	const preview = trpc.getCertificateInvitationPreview.useQuery(
		{ projectId },
		{
			refetchOnWindowFocus: false,
			retry: false,
			// Fora do modo sob demanda a rodada não existe; pedir só renderia
			// o erro de pré-condição no lugar da explicação.
			enabled: issuanceMode === "on_demand",
		},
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

	if (issuanceMode === undefined) {
		return <Skeleton className="h-40 w-full" />;
	}
	// A aba é permanente; fora do modo sob demanda ela explica o motivo em vez
	// de mostrar um erro de pré-condição da API.
	if (issuanceMode !== "on_demand") {
		return (
			<Card>
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						<Mail className="h-4 w-4" />
						Convidar participantes
					</CardTitle>
					<CardDescription>
						O envio de convites está disponível apenas para eventos
						que emitem sob demanda. Para eventos que emitem por
						rodada, a emissão é feita pela organização. Configure
						quem emite na página de configurações do evento.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<Button asChild size="sm" variant="outline">
						<Link href="/dashboard/settings/certificates">
							Definir quem emite
						</Link>
					</Button>
				</CardContent>
			</Card>
		);
	}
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
					O convite avisa aqueles que já podem emitir e os direciona
					para a página de emissão. O envio respeita a cota diária de
					e-mails do evento, portanto, o que passar do limite fica na
					fila.
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{/* <Alert>
					<Info />
					<AlertTitle>
						Não se preocupe, cada rodada é única!
					</AlertTitle>
					<AlertDescription>
						Convidar de novo depois de corrigir presenças alcança as
						pessoas outra vez, sem mandar duas cópias na mesma
						rodada.
					</AlertDescription>
				</Alert> */}
				<CountsList counts={counts} />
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
