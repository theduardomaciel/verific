"use client";

import { useState } from "react";

import { MessageSquareWarning } from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

import { RequestReviewDialog } from "@/components/certificates/request-review-dialog";

import { trpc } from "@/lib/trpc/react";

/**
 * Aviso de que dá para pedir revisão da carga.
 *
 * As horas saem da presença registrada, então quem participou de algo que não
 * entrou não tem como corrigir sozinho. O aviso lembra disso e já aponta as
 * atividades com inscrição e sem presença — as que costumam ficar de fora.
 *
 * Usa `getMyCertificateOffer`, a mesma query do cartão de emissão: na mesma
 * página o React Query reaproveita o resultado.
 */
export function RequestReviewCard({ projectId }: { projectId: string }) {
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId },
		{ refetchOnWindowFocus: false, retry: false },
	);
	const [open, setOpen] = useState(false);
	const [submitted, setSubmitted] = useState(false);

	// Sem inscrição no evento não há carga a revisar.
	if (!offer.data?.enrolled) return null;

	const notCounted = offer.data.notCountedActivities;

	return (
		<Alert>
			<MessageSquareWarning />
			<AlertTitle>
				Faltou alguma atividade na sua carga horária?
			</AlertTitle>
			<AlertDescription>
				<div className="flex flex-col gap-3">
					{notCounted.length > 0 ? (
						<p>
							Você tem inscrição sem presença registrada em:{" "}
							{notCounted
								.map((activity) => activity.title)
								.join(", ")}
							. Se você participou, peça uma revisão.
						</p>
					) : (
						<p>
							Participou de algo que não aparece nas suas horas?
							Peça uma revisão para a organização do evento.
						</p>
					)}
					{submitted ? (
						<p className="text-muted-foreground">
							Pedido registrado. A organização vai conferir e
							corrigir a presença se for o caso.
						</p>
					) : null}
					<div>
						<Button
							variant="outline"
							size="sm"
							disabled={submitted}
							onClick={() => setOpen(true)}
						>
							{submitted ? "Pedido enviado" : "Solicitar revisão"}
						</Button>
					</div>
				</div>
			</AlertDescription>

			<RequestReviewDialog
				projectId={projectId}
				open={open}
				onOpenChange={setOpen}
				suggestedActivities={notCounted.map((activity) => ({
					activityId: activity.activityId,
					title: activity.title,
				}))}
				onSubmitted={() => setSubmitted(true)}
			/>
		</Alert>
	);
}
