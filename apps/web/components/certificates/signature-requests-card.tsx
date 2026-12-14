"use client";

import { useState } from "react";

import { Copy, RotateCw, Send, X } from "lucide-react";
import { toast } from "sonner";

import { formatInstant } from "@verific/drizzle/time";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { SignatureRequestDialog } from "@/components/certificates/signature-request-dialog";
import { useEventTimeZone } from "@/components/event-time-zone";

import { trpc } from "@/lib/trpc/react";

/**
 * Fila de convites de assinatura do evento.
 *
 * Cada linha mostra em que pé o convite está, porque "enviado" e "assinado" são
 * coisas diferentes e o organizador precisa saber quem cobrar. O status vem do
 * servidor: a página não deduz nada.
 */

const STATUS_LABELS: Record<string, string> = {
	pending: "Aguardando envio",
	sent: "Convidado",
	viewed: "Abriu o link",
	authenticated: "Confirmou o código",
	signed: "Assinou",
	declined: "Recusou",
	expired: "Expirado",
	revoked: "Cancelado",
};

const STATUS_VARIANTS: Record<
	string,
	"default" | "secondary" | "destructive" | "outline"
> = {
	signed: "default",
	declined: "destructive",
	expired: "destructive",
	revoked: "outline",
	authenticated: "secondary",
	viewed: "secondary",
	sent: "outline",
	pending: "outline",
};

export function SignatureRequestsCard({ projectId }: { projectId: string }) {
	const timeZone = useEventTimeZone();
	const utils = trpc.useUtils();
	const [dialogOpen, setDialogOpen] = useState(false);
	const list = trpc.listSignatureRequests.useQuery({ projectId });

	function invalidate() {
		return utils.listSignatureRequests.invalidate({ projectId });
	}

	const resend = trpc.resendSignatureRequest.useMutation({
		onSuccess: async () => {
			await invalidate();
			toast.success(
				"Convite reenviado. O link anterior deixou de valer.",
			);
		},
		onError: (error) => toast.error(error.message),
	});
	const remind = trpc.sendSignatureReminder.useMutation({
		onSuccess: async () => {
			await invalidate();
			toast.success("Lembrete enviado.");
		},
		onError: (error) => toast.error(error.message),
	});
	const revoke = trpc.revokeSignatureRequest.useMutation({
		onSuccess: async () => {
			await invalidate();
			toast.success("Convite cancelado.");
		},
		onError: (error) => toast.error(error.message),
	});

	async function copyLink(requestId: string) {
		const result = await utils.client.getSignatureRequestLink.query({
			projectId,
			requestId,
		});
		const url = `${window.location.origin}/assinar/${result.token}`;
		await navigator.clipboard.writeText(url);
		toast.success("Link copiado. Ele é pessoal e intransferível.");
	}

	const rows = list.data ?? [];

	return (
		<Card>
			<CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
				<div>
					<CardTitle>Assinaturas por link</CardTitle>
					<p className="text-muted-foreground text-sm">
						Convide quem precisa assinar os certificados. A
						assinatura é feita no aparelho do signatário, com
						confirmação por e-mail.
					</p>
				</div>
				<Button type="button" onClick={() => setDialogOpen(true)}>
					Convidar signatário
				</Button>
			</CardHeader>
			<CardContent className="flex flex-col gap-3">
				{list.isPending ? (
					<p className="text-muted-foreground text-sm">Carregando…</p>
				) : null}

				{!list.isPending && rows.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						Nenhum convite ainda. Use o botão acima para convidar a
						primeira pessoa.
					</p>
				) : null}

				{rows.map((row) => {
					const live =
						row.status === "sent" ||
						row.status === "viewed" ||
						row.status === "authenticated" ||
						row.status === "pending";
					const timeline = row.signedAt
						? `Assinou em ${formatDate(row.signedAt, timeZone)}`
						: row.tokenExpiresAt
							? `Convite válido até ${formatDate(
									row.tokenExpiresAt,
									timeZone,
								)}`
							: "Sem prazo";
					return (
						<div
							key={row.id}
							className="flex flex-col gap-3 rounded-md border p-3 sm:flex-row sm:items-center"
						>
							<div className="min-w-0 flex-1">
								<div className="flex flex-wrap items-center gap-2">
									<p className="truncate text-sm font-medium">
										{row.signerName}
									</p>
									<Badge
										variant={
											STATUS_VARIANTS[row.status] ??
											"outline"
										}
									>
										{STATUS_LABELS[row.status] ??
											row.status}
									</Badge>
								</div>
								<p className="text-muted-foreground truncate text-xs">
									{row.signerEmail}
									{row.signerTitle
										? ` · ${row.signerTitle}`
										: ""}
								</p>
								<p className="text-muted-foreground text-xs">
									{timeline}
								</p>
							</div>
							<div className="flex flex-wrap items-center gap-1">
								{live ? (
									<>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											onClick={() =>
												void copyLink(row.id)
											}
										>
											<Copy className="size-4" />
											<span className="sr-only sm:not-sr-only">
												Copiar link
											</span>
										</Button>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={resend.isPending}
											onClick={() =>
												resend.mutate({
													projectId,
													requestId: row.id,
												})
											}
										>
											<RotateCw className="size-4" />
											<span className="sr-only sm:not-sr-only">
												Reenviar
											</span>
										</Button>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={remind.isPending}
											onClick={() =>
												remind.mutate({
													projectId,
													requestId: row.id,
												})
											}
										>
											<Send className="size-4" />
											<span className="sr-only sm:not-sr-only">
												Lembrar
											</span>
										</Button>
										<Button
											type="button"
											size="sm"
											variant="ghost"
											disabled={revoke.isPending}
											onClick={() =>
												revoke.mutate({
													projectId,
													requestId: row.id,
												})
											}
										>
											<X className="size-4" />
											<span className="sr-only sm:not-sr-only">
												Cancelar
											</span>
										</Button>
									</>
								) : null}
							</div>
						</div>
					);
				})}
			</CardContent>

			<SignatureRequestDialog
				open={dialogOpen}
				onOpenChange={setDialogOpen}
				projectId={projectId}
			/>
		</Card>
	);
}

function formatDate(value: string | Date, timeZone: string): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return "—";
	return formatInstant(date, timeZone, {
		dateStyle: "short",
		timeStyle: "short",
	});
}
