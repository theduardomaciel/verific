"use client";

import { useId, useMemo, useState } from "react";

import { Certificate, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { RadioGroup } from "@/components/ui/radio-group";
import { Skeleton } from "@/components/ui/skeleton";

import {
	CertificateIssuedDialog,
	type IssuedCertificate,
} from "@/components/certificates/certificate-issued-dialog";
import { ConfirmDataDialog } from "@/components/certificates/confirm-data-dialog";

import { trpc } from "@/lib/trpc/react";

import { AggregatedDocumentCard } from "./aggregated-document-card";
import {
	groupCertificateOptions,
	optionKey,
	type CertificateOptionRef,
	type Option,
} from "./certificate-options";
import { CertificatePartsSection } from "./certificate-parts-section";

export type { CertificateOptionRef } from "./certificate-options";

/**
 * Emissão do próprio certificado (modo sob demanda).
 *
 * Mostra a carga apurada e o que a pessoa pode emitir, com o motivo quando não
 * dá. Emitir passa primeiro pela conferência dos dados, que tem dois passos:
 * corrigir o que a organização liberou e reler o rascunho. Nada é gravado até o
 * segundo passo, e é ele que emite — o documento é definitivo (o snapshot não
 * muda depois). A emissão bem-sucedida abre o diálogo de sucesso com confete.
 *
 * Cada opção diz o que cobre: o total do evento, a participação no evento
 * (só a presença) ou uma atividade. O total substitui as partes — por isso a
 * emissão dele pede uma confirmação explícita quando já existem documentos.
 */
export function IssueCertificateCard({
	projectId,
	onViewCertificates,
	onViewCertificate,
}: {
	projectId: string;
	/**
	 * Abre a lista de certificados emitidos, quando a tela tem uma, com o id
	 * do documento recém-emitido para destacá-lo.
	 */
	onViewCertificates?: (certificateId: string) => void;
	/** Abre a lista destacando o certificado já emitido desta opção. */
	onViewCertificate?: (option: CertificateOptionRef) => void;
}) {
	const utils = trpc.useUtils();
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId },
		{ refetchOnWindowFocus: false, retry: false },
	);
	const [selected, setSelected] = useState<string | null>(null);
	const [ackClosure, setAckClosure] = useState(false);
	const closureConsentId = useId();
	const [confirmOpen, setConfirmOpen] = useState(false);
	// O certificado emitido abre o diálogo de sucesso; fechar o diálogo
	// limpa o estado.
	const [issued, setIssued] = useState<IssuedCertificate | null>(null);

	const options = useMemo<Option[]>(
		() => (offer.data?.options ?? []) as Option[],
		[offer.data],
	);
	const chosen = useMemo(
		() => options.find((option) => optionKey(option) === selected) ?? null,
		[options, selected],
	);
	// O documento oficial (escopo do evento) fica separado das partes: ele cobre
	// o evento inteiro e, quando a sobreposição é restrita, fechar as partes é
	// consequência de emiti-lo.
	const { official, parts, activityGroups } = useMemo(
		() => groupCertificateOptions(options),
		[options],
	);

	const issue = trpc.issueMyCertificate.useMutation({
		onSuccess: async (result, variables) => {
			// O diálogo de sucesso (com confete) é o aviso da emissão. O tipo
			// vem da emissão (e não da opção marcada, que a invalidação pode
			// limpar): é ele que dá o título da prévia.
			setIssued({
				id: result.certificateId,
				code: result.code,
				kind: variables.kind,
				alreadyIssued: result.alreadyIssued,
			});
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

	const { receptionNeedsActivity } = offer.data;

	// Emitir o total fecha as partes: a confirmação é obrigatória, porque a
	// decisão não tem volta. Depois de emitido (ou bloqueado pela sobreposição)
	// não há mais o que confirmar — o rádio fica selecionado na lista, mas o
	// aviso e o aceite saem junto com a possibilidade de emitir.
	const closesOthers = Boolean(chosen?.closesOtherOptions && chosen.eligible);

	// O aceite vale para a opção marcada: trocar de opção (pelo rádio ou por um
	// clique na linha) volta a exigir a confirmação.
	function updateSelection(value: string) {
		setSelected(value);
		setAckClosure(false);
	}

	function emit() {
		if (!chosen) return;
		setConfirmOpen(true);
	}

	// Devolve a promessa da emissão: o diálogo de conferência fica aberto com
	// o carregamento até ela responder.
	function confirmAndIssue() {
		if (!chosen) return;
		return issue.mutateAsync({
			projectId,
			kind: chosen.kind,
			scope: chosen.scope,
			activityId: chosen.activityId,
		});
	}

	return (
		<Card>
			<CardContent className="flex flex-col gap-4">
				{receptionNeedsActivity ? (
					<p className="text-muted-foreground text-xs">
						As horas de participação no evento só entram para quem
						assistiu a pelo menos uma atividade.
					</p>
				) : null}

				{options.length === 0 ? (
					<p className="text-muted-foreground text-sm">
						Nenhum documento disponível para você neste evento.
					</p>
				) : (
					<RadioGroup
						value={selected ?? ""}
						onValueChange={updateSelection}
						className="flex flex-col gap-3"
					>
						{official.length > 0 ? (
							<AggregatedDocumentCard
								options={official}
								closesOthers={closesOthers}
								ackClosure={ackClosure}
								onAckClosureChange={setAckClosure}
								closureConsentId={closureConsentId}
								onSelectOption={(option) =>
									updateSelection(optionKey(option))
								}
								onViewCertificate={onViewCertificate}
							/>
						) : null}

						{parts.length > 0 || activityGroups.length > 0 ? (
							<CertificatePartsSection
								parts={parts}
								activityGroups={activityGroups}
								onSelectOption={(option) =>
									updateSelection(optionKey(option))
								}
								onViewCertificate={onViewCertificate}
							/>
						) : null}
					</RadioGroup>
				)}

				<div className="flex justify-end">
					<Button
						disabled={
							!chosen ||
							!chosen.eligible ||
							issue.isPending ||
							(closesOthers && !ackClosure)
						}
						onClick={emit}
					>
						{issue.isPending ? (
							<Loader2 className="animate-spin" />
						) : (
							<Certificate />
						)}
						{issue.isPending ? "Emitindo…" : "Emitir certificado"}
					</Button>
				</div>
			</CardContent>

			<ConfirmDataDialog
				projectId={projectId}
				open={confirmOpen}
				onOpenChange={setConfirmOpen}
				// A emissão é a última ação do diálogo: o titular passa pela
				// correção dos dados, depois lê o que vai para o PDF e só então
				// confirma — o documento é definitivo.
				onConfirmed={confirmAndIssue}
			/>

			<CertificateIssuedDialog
				open={issued !== null}
				certificate={issued}
				// A prévia do documento usa a marca do evento que emitiu.
				branding={{
					eventName: offer.data.event.name,
					...offer.data.event.branding,
				}}
				onOpenChange={(open) => {
					if (!open) setIssued(null);
				}}
				onViewCertificates={onViewCertificates}
			/>
		</Card>
	);
}
