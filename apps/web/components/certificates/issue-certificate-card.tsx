"use client";

import { useId, useMemo, useState } from "react";

import { ArrowUpRight, Vote, StickyNotes } from "lucide-react";
import { toast } from "sonner";

import type { CertificateCandidateEligibility } from "@verific/api/certificates/eligibility";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { CheckboxField } from "@/components/ui/checkbox-field";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import {
	CertificateIssuedDialog,
	type IssuedCertificate,
} from "@/components/certificates/certificate-issued-dialog";
import { ConfirmDataDialog } from "@/components/certificates/confirm-data-dialog";

import { trpc } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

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

type Option = {
	kind: "participant" | "monitor" | "speaker";
	scope: "event" | "activity" | "reception";
	activityId: string | null;
	label: string;
	workloadMinutes: number;
	eligible: boolean;
	/** Estado estável de `eligible`/`reason` (vem da API; opcional nos mocks). */
	eligibility?: CertificateCandidateEligibility;
	reason: string | null;
	/** Emitir esta opção fecha as outras do mesmo tipo (total do evento). */
	closesOtherOptions: boolean;
};

/** O que identifica uma opção na lista de certificados já emitidos. */
export type CertificateOptionRef = Pick<
	Option,
	"kind" | "scope" | "activityId"
>;

function optionKey(option: Option) {
	return `${option.kind}:${option.scope}:${option.activityId ?? ""}`;
}

/** Título da seção que agrupa os documentos por atividade. */
const ACTIVITY_SECTION_TITLES: Record<Option["kind"], string> = {
	participant: "Por atividade",
	monitor: "Monitoria por atividade",
	speaker: "Palestra por atividade",
};

function describe(option: Option): string | null {
	switch (option.scope) {
		case "activity":
			return null;
		case "reception":
			return "Somente as horas de presença no evento (credenciamento), sem as atividades";
		case "event":
			switch (option.kind) {
				case "speaker":
					return "Carga horária de todas as atividades em que você foi palestrante";
				case "monitor":
					return "Carga horária de todas as atividades que você monitorou";
				default:
					return "Carga horária de todo o evento, incluindo as atividades das quais você participou e os dias de evento em que você esteve presente";
			}
		default:
			return null;
	}
}

/**
 * Uma linha do grupo de opções. O documento oficial dispensa a borda porque
 * já está dentro do painel destacado; as partes usam a borda padrão.
 *
 * Já emitido: o rádio some (não há o que marcar), fica o ícone de concluído e
 * o botão que leva ao documento na aba de certificados. Bloqueio por
 * sobreposição (emitiu o total e sobrou parte, ou o contrário): a linha fica
 * apagada com cursor bloqueado, e o rádio continua visível e desabilitado.
 */
function OptionRow({
	option,
	bordered = true,
	onViewCertificate,
}: {
	option: Option;
	bordered?: boolean;
	onViewCertificate?: (option: CertificateOptionRef) => void;
}) {
	const key = optionKey(option);
	const description = describe(option);
	// O estado estruturado diz o motivo: já emitido (rádio escondido, botão de
	// "Ver certificado") ou bloqueio por sobreposição (apagado + cursor bloqueado).
	const alreadyIssued =
		!option.eligible && option.eligibility === "already_issued";
	const blockedByOverlap =
		!option.eligible && option.eligibility === "overlap_blocked";
	return (
		<div
			className={cn(
				bordered
					? "flex items-start gap-3 rounded-md border p-3"
					: "flex items-start gap-3",
				blockedByOverlap && "cursor-not-allowed",
			)}
		>
			<div
				className={cn(
					"flex min-w-0 flex-1 items-start gap-3",
					blockedByOverlap && "opacity-60",
				)}
			>
				<RadioGroupItem
					id={`certificate-option-${key}`}
					value={key}
					disabled={!option.eligible}
					className={cn("mt-0.5", alreadyIssued && "hidden")}
				/>
				<div className="flex flex-col gap-0.5">
					<Label
						htmlFor={`certificate-option-${key}`}
						className="font-medium"
					>
						{alreadyIssued ? (
							<Vote className="text-primary mt-px inline-block h-4 w-4" />
						) : null}
						{option.label} ·{" "}
						{formatWorkloadMinutes(option.workloadMinutes)}
					</Label>
					{description ? (
						<span className="text-muted-foreground cursor-default text-xs">
							{description}
						</span>
					) : null}
					{option.reason ? (
						<span className="text-muted-foreground cursor-default text-xs">
							{option.reason}
						</span>
					) : null}
				</div>
			</div>
			{alreadyIssued && onViewCertificate ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="ml-auto shrink-0"
					onClick={() => onViewCertificate(option)}
				>
					<ArrowUpRight />
					Ver certificado
				</Button>
			) : null}
		</div>
	);
}

export function IssueCertificateCard({
	projectId,
	onViewCertificates,
	onViewCertificate,
}: {
	projectId: string;
	/** Abre a lista de certificados emitidos, quando a tela tem uma. */
	onViewCertificates?: () => void;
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
	// consequência de emiti-lo. As atividades vêm agrupadas pelo tipo de vínculo
	// para o nome da atividade ser o único rótulo da linha.
	const { official, parts, activityGroups } = useMemo(() => {
		const byKind = new Map<Option["kind"], Option[]>();
		for (const option of options) {
			if (option.scope !== "activity") continue;
			const list = byKind.get(option.kind) ?? [];
			list.push(option);
			byKind.set(option.kind, list);
		}
		return {
			official: options.filter((option) => option.scope === "event"),
			parts: options.filter((option) => option.scope === "reception"),
			activityGroups: [...byKind.entries()].map(([kind, list]) => ({
				title: ACTIVITY_SECTION_TITLES[kind],
				options: list,
			})),
		};
	}, [options]);

	const issue = trpc.issueMyCertificate.useMutation({
		onSuccess: async (result) => {
			// O diálogo de sucesso (com confete) é o aviso da emissão.
			setIssued({
				id: result.certificateId,
				code: result.code,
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

	// Emitir o total fecha as partes: a confirmação é obrigatória, com ou sem
	// documento já emitido, porque a decisão não tem volta.
	const closesOthers = Boolean(chosen?.closesOtherOptions);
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
						onValueChange={(value) => {
							setSelected(value);
							setAckClosure(false);
						}}
						className="flex flex-col gap-3"
					>
						{official.length > 0 ? (
							<div className="border-primary/40 bg-primary/5 flex flex-col gap-3 rounded-lg border p-3">
								<div className="flex flex-wrap items-center gap-2">
									<StickyNotes className="text-primary h-4 w-4" />
									<span className="text-primary text-xs font-semibold tracking-wide uppercase">
										Documento agregado
									</span>
									<Badge
										variant="outline"
										className="border-primary/40 text-primary ml-auto hidden md:block"
									>
										Cobre o evento inteiro
									</Badge>
								</div>
								{official.map((option) => (
									<OptionRow
										key={optionKey(option)}
										option={option}
										bordered={false}
										onViewCertificate={onViewCertificate}
									/>
								))}
								{closesOthers ? (
									<div className="border-info/30 bg-info/5 flex flex-col gap-2 rounded-md border p-3 text-sm">
										<p className="font-medium">
											Este certificado cobre toda a sua
											carga horária acumulada durante o
											evento.
										</p>
										<p>
											Por isso, caso opte por emitir o
											certificado geral,{" "}
											<strong>
												não será possível emitir
												certificados individuais por
												atividade ou pela participação
												nos dias de evento
											</strong>
											. Caso prefira emitir os
											certificados individualmente, não
											prossiga com a emissão do
											certificado geral do evento.
										</p>
										<CheckboxField
											id={closureConsentId}
											className="items-start"
											checked={ackClosure}
											onCheckedChange={setAckClosure}
										>
											Entendo que, ao emitir o total do
											evento, não poderei emitir os
											certificados avulsos deste evento.
										</CheckboxField>
									</div>
								) : null}
							</div>
						) : null}

						{parts.length > 0 || activityGroups.length > 0 ? (
							<div className="flex flex-col gap-3">
								<div className="flex items-center gap-3">
									<Separator className="flex-1" />
									<span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
										Partes do evento
									</span>
									<Separator className="flex-1" />
								</div>
								{parts.map((option) => (
									<OptionRow
										key={optionKey(option)}
										option={option}
										onViewCertificate={onViewCertificate}
									/>
								))}
								{activityGroups.map((group) => (
									<div
										key={group.title}
										className="flex flex-col gap-2"
									>
										<p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
											{group.title}
										</p>
										{group.options.map((option) => (
											<OptionRow
												key={optionKey(option)}
												option={option}
												onViewCertificate={
													onViewCertificate
												}
											/>
										))}
									</div>
								))}
							</div>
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
				onOpenChange={(open) => {
					if (!open) setIssued(null);
				}}
				onViewCertificates={onViewCertificates}
			/>
		</Card>
	);
}
