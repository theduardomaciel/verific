"use client";

import { useMemo, useState } from "react";

import { Award, Download } from "lucide-react";
import { toast } from "sonner";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";

import { ConfirmDataDialog } from "@/components/certificates/confirm-data-dialog";

import { trpc } from "@/lib/trpc/react";

/**
 * Emissão do próprio certificado (modo sob demanda).
 *
 * Mostra a carga apurada e o que a pessoa pode emitir, com o motivo quando não
 * dá. Emitir passa primeiro pela conferência dos dados: o documento é definitivo
 * (o snapshot não muda depois), então o titular precisa ver nome e formulário
 * antes de gerar.
 */

type Option = {
	kind: "participant" | "monitor" | "speaker";
	scope: "event" | "activity" | "reception";
	activityId: string | null;
	label: string;
	workloadMinutes: number;
	eligible: boolean;
	reason: string | null;
};

function optionKey(option: Option) {
	return `${option.kind}:${option.scope}:${option.activityId ?? ""}`;
}

export function IssueCertificateCard({ projectId }: { projectId: string }) {
	const utils = trpc.useUtils();
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId },
		{ refetchOnWindowFocus: false, retry: false },
	);
	const [selected, setSelected] = useState<string | null>(null);
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [issued, setIssued] = useState<{ id: string; code: string } | null>(
		null,
	);

	const options = useMemo<Option[]>(
		() => (offer.data?.options ?? []) as Option[],
		[offer.data],
	);
	const chosen = useMemo(
		() => options.find((option) => optionKey(option) === selected) ?? null,
		[options, selected],
	);

	const issue = trpc.issueMyCertificate.useMutation({
		onSuccess: async (result) => {
			setIssued({ id: result.certificateId, code: result.code });
			toast.success(
				result.alreadyIssued
					? "Você já tinha este certificado — é este aqui."
					: "Certificado emitido.",
			);
			await utils.getMyCertificateOffer.invalidate({ projectId });
			await utils.getMyCertificates.invalidate();
		},
		onError: (error) => toast.error(error.message),
	});

	if (offer.isPending) {
		return <Skeleton className="h-40 w-full" />;
	}
	if (offer.isError || !offer.data) return null;
	// Fora do modo sob demanda a organização emite; nada a fazer aqui.
	if (!offer.data.enrolled || offer.data.event.issuanceMode !== "on_demand") {
		return null;
	}

	const { minimumWorkload, receptionNeedsActivity, totalMinutes } =
		offer.data;

	function emit() {
		if (!chosen) return;
		setConfirmOpen(true);
	}

	function confirmAndIssue() {
		if (!chosen) return;
		issue.mutate({
			projectId,
			kind: chosen.kind,
			scope: chosen.scope,
			activityId: chosen.activityId,
		});
	}

	return (
		<Card>
			<CardHeader>
				<CardTitle className="flex items-center gap-2">
					<Award className="h-4 w-4" />
					Seu certificado
				</CardTitle>
				<CardDescription>
					Confira seus dados e emita. Carga apurada:{" "}
					{formatWorkloadMinutes(totalMinutes)}.
					{minimumWorkload.missingMinutes !== null
						? ` Faltam ${formatWorkloadMinutes(
								minimumWorkload.missingMinutes,
							)} para a carga mínima do evento.`
						: ""}
				</CardDescription>
			</CardHeader>
			<CardContent className="flex flex-col gap-4">
				{receptionNeedsActivity ? (
					<p className="text-muted-foreground text-xs">
						As horas de recepção só entram para quem participou de
						ao menos uma atividade.
					</p>
				) : null}

				{options.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						Nada para emitir neste evento ainda.
					</p>
				) : (
					<RadioGroup
						value={selected ?? ""}
						onValueChange={setSelected}
						className="flex flex-col gap-2"
					>
						{options.map((option) => {
							const key = optionKey(option);
							return (
								<div
									key={key}
									className="flex items-start gap-3 rounded-md border p-3"
								>
									<RadioGroupItem
										id={`certificate-option-${key}`}
										value={key}
										disabled={!option.eligible}
									/>
									<div className="flex flex-col gap-0.5">
										<Label
											htmlFor={`certificate-option-${key}`}
											className="font-medium"
										>
											{option.label} ·{" "}
											{formatWorkloadMinutes(
												option.workloadMinutes,
											)}
										</Label>
										{option.reason ? (
											<span className="text-muted-foreground text-xs">
												{option.reason}
											</span>
										) : null}
									</div>
								</div>
							);
						})}
					</RadioGroup>
				)}

				{issued ? (
					<div className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
						<span>
							Emitido. Código: <strong>{issued.code}</strong>
						</span>
						<Button asChild variant="outline" size="sm">
							<a href={`/api/certificates/${issued.id}/pdf`}>
								<Download className="h-4 w-4" />
								Baixar PDF
							</a>
						</Button>
					</div>
				) : null}

				<div className="flex justify-end">
					<Button
						disabled={
							!chosen || !chosen.eligible || issue.isPending
						}
						onClick={emit}
					>
						{issue.isPending
							? "Emitindo…"
							: "Conferir dados e emitir"}
					</Button>
				</div>
			</CardContent>

			<ConfirmDataDialog
				projectId={projectId}
				open={confirmOpen}
				onOpenChange={setConfirmOpen}
				// Salvar os dados é o gatilho da emissão: é o "confirme que está
				// tudo certo" que o titular vê antes do documento existir.
				onConfirmed={confirmAndIssue}
			/>
		</Card>
	);
}
