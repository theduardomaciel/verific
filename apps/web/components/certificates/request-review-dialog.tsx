"use client";

import { useState } from "react";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import {
	certificateRequestReasons,
	CERTIFICATE_REQUEST_REASON_LABELS,
	CERTIFICATE_REQUEST_MESSAGE_MAX,
	certificateRequestReasonSchema,
	requestMessageRequired,
	type CertificateRequestReason,
} from "@verific/drizzle/certificate-requests";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

import { trpc } from "@/lib/trpc/react";

/**
 * Pedido de revisão da carga horária.
 *
 * A carga vem da presença registrada, então a pessoa não tem como corrigir
 * sozinha. O pedido é um recado para a organização: nada muda na hora. As
 * atividades inscritas sem presença vêm pré-selecionáveis porque são
 * justamente as que costumam ficar de fora por engano na chamada.
 */

const NO_ACTIVITY = "none";

export interface SuggestedActivity {
	activityId: string;
	title: string;
}

interface Props {
	projectId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	suggestedActivities: SuggestedActivity[];
	/** Chamado depois que o pedido é registrado (novo ou já existente). */
	onSubmitted?: () => void;
}

export function RequestReviewDialog({
	projectId,
	open,
	onOpenChange,
	suggestedActivities,
	onSubmitted,
}: Props) {
	if (!open) return null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px]">
				<RequestReviewForm
					projectId={projectId}
					suggestedActivities={suggestedActivities}
					onCancel={() => onOpenChange(false)}
					onSubmitted={() => {
						onOpenChange(false);
						onSubmitted?.();
					}}
				/>
			</DialogContent>
		</Dialog>
	);
}

function RequestReviewForm({
	projectId,
	suggestedActivities,
	onCancel,
	onSubmitted,
}: {
	projectId: string;
	suggestedActivities: SuggestedActivity[];
	onCancel: () => void;
	onSubmitted: () => void;
}) {
	const [reason, setReason] = useState<CertificateRequestReason>(
		certificateRequestReasons[0],
	);
	const [activityId, setActivityId] = useState(
		suggestedActivities[0]?.activityId ?? NO_ACTIVITY,
	);
	const [message, setMessage] = useState("");

	const submit = trpc.requestCertificateReview.useMutation({
		onSuccess: (result) => {
			toast.success(
				result.created
					? "Pedido enviado para a organização."
					: "Você já tinha um pedido aberto — ele está com a organização.",
			);
			onSubmitted();
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível enviar o pedido.");
		},
	});

	const messageRequired = requestMessageRequired(reason);
	const trimmedMessage = message.trim();
	const invalid = messageRequired && trimmedMessage.length < 10;

	function handleSubmit() {
		if (invalid || submit.isPending) return;
		submit.mutate({
			projectId,
			reason: certificateRequestReasonSchema.parse(reason),
			activityId: activityId === NO_ACTIVITY ? null : activityId,
			message: trimmedMessage || undefined,
		});
	}

	return (
		<>
			<DialogHeader hasCloseButton>
				<DialogTitle>Solicitar revisão</DialogTitle>
				<DialogDescription>
					Conte o que não bate. A organização confere a chamada e, se
					preciso, corrige a presença — o certificado passa a sair com
					a carga certa.
				</DialogDescription>
			</DialogHeader>

			<div className="flex flex-col gap-4">
				<div className="grid gap-2">
					<Label>O que aconteceu</Label>
					<RadioGroup
						value={reason}
						onValueChange={(value) =>
							setReason(
								certificateRequestReasonSchema.parse(value),
							)
						}
						className="flex flex-col gap-2"
					>
						{certificateRequestReasons.map((option) => (
							<div
								key={option}
								className="flex items-start gap-3 rounded-md border p-3"
							>
								<RadioGroupItem
									id={`review-reason-${option}`}
									value={option}
								/>
								<Label
									htmlFor={`review-reason-${option}`}
									className="font-normal"
								>
									{CERTIFICATE_REQUEST_REASON_LABELS[option]}
								</Label>
							</div>
						))}
					</RadioGroup>
				</div>

				{suggestedActivities.length > 0 ? (
					<div className="grid gap-2">
						<Label htmlFor="review-activity">Atividade</Label>
						<Select
							value={activityId}
							onValueChange={setActivityId}
						>
							<SelectTrigger
								id="review-activity"
								className="w-full"
							>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value={NO_ACTIVITY}>
									Não é sobre uma atividade específica
								</SelectItem>
								{suggestedActivities.map((activity) => (
									<SelectItem
										key={activity.activityId}
										value={activity.activityId}
									>
										{activity.title}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						<p className="text-muted-foreground text-xs">
							As atividades listadas são as que você tem inscrição
							sem presença registrada.
						</p>
					</div>
				) : null}

				<div className="grid gap-2">
					<Label htmlFor="review-message">
						Mensagem{messageRequired ? "" : " (opcional)"}
					</Label>
					<Textarea
						id="review-message"
						value={message}
						onChange={(event) => setMessage(event.target.value)}
						placeholder="Ex.: participei dos dois dias do minicurso, mas só o primeiro dia apareceu."
						rows={4}
						maxLength={CERTIFICATE_REQUEST_MESSAGE_MAX}
						required={messageRequired}
					/>
				</div>
			</div>

			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					onClick={onCancel}
					disabled={submit.isPending}
				>
					Cancelar
				</Button>
				<Button
					type="button"
					onClick={handleSubmit}
					disabled={submit.isPending || invalid}
				>
					{submit.isPending ? (
						<Loader2 className="animate-spin" />
					) : null}
					{submit.isPending ? "Enviando…" : "Enviar pedido"}
				</Button>
			</DialogFooter>
		</>
	);
}
