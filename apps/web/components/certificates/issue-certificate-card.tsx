"use client";

import { useId, useMemo, useState } from "react";

import { Download, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";

import { ConfirmDataDialog } from "@/components/certificates/confirm-data-dialog";

import { downloadCertificatePdf } from "@/lib/certificates/download";
import { trpc } from "@/lib/trpc/react";

/**
 * Emissão do próprio certificado (modo sob demanda).
 *
 * Mostra a carga apurada e o que a pessoa pode emitir, com o motivo quando não
 * dá. Emitir passa primeiro pela conferência dos dados, que tem dois passos:
 * corrigir o que a organização liberou e reler o rascunho. Nada é gravado até o
 * segundo passo, e é ele que emite — o documento é definitivo (o snapshot não
 * muda depois).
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
	reason: string | null;
	/** Emitir esta opção fecha as outras do mesmo tipo (total do evento). */
	closesOtherOptions: boolean;
};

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
 */
function OptionRow({
	option,
	bordered = true,
}: {
	option: Option;
	bordered?: boolean;
}) {
	const key = optionKey(option);
	const description = describe(option);
	return (
		<div
			className={
				bordered
					? "flex items-start gap-3 rounded-md border p-3"
					: "flex items-start gap-3"
			}
		>
			<RadioGroupItem
				id={`certificate-option-${key}`}
				value={key}
				disabled={!option.eligible}
				className="mt-0.5"
			/>
			<div className="flex flex-col gap-0.5">
				<Label
					htmlFor={`certificate-option-${key}`}
					className="font-medium"
				>
					{option.label} ·{" "}
					{formatWorkloadMinutes(option.workloadMinutes)}
				</Label>
				{description ? (
					<span className="text-muted-foreground text-xs">
						{description}
					</span>
				) : null}
				{option.reason ? (
					<span className="text-muted-foreground text-xs">
						{option.reason}
					</span>
				) : null}
			</div>
		</div>
	);
}

export function IssueCertificateCard({ projectId }: { projectId: string }) {
	const utils = trpc.useUtils();
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId },
		{ refetchOnWindowFocus: false, retry: false },
	);
	const [selected, setSelected] = useState<string | null>(null);
	const [ackClosure, setAckClosure] = useState(false);
	const closureConsentId = useId();
	const [confirmOpen, setConfirmOpen] = useState(false);
	const [issued, setIssued] = useState<{ id: string; code: string } | null>(
		null,
	);
	const [downloading, setDownloading] = useState(false);

	// Download por blob: um `<a href>` cru levaria a pessoa para a rota do PDF
	// quando ela responde erro (PDF em geração, sessão vencida).
	async function downloadIssued() {
		if (!issued || downloading) return;
		setDownloading(true);
		try {
			await downloadCertificatePdf(issued.id);
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Não foi possível baixar o certificado.",
			);
		} finally {
			setDownloading(false);
		}
	}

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
									<ShieldCheck className="text-primary h-4 w-4" />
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
										<div className="flex items-start gap-2">
											<Checkbox
												id={closureConsentId}
												checked={ackClosure}
												onCheckedChange={(checked) =>
													setAckClosure(
														checked === true,
													)
												}
												className="mt-0.5"
											/>
											<Label
												htmlFor={closureConsentId}
												className="text-sm font-normal"
											>
												Entendo que, ao emitir o total
												do evento, não poderei emitir os
												certificados avulsos deste
												evento.
											</Label>
										</div>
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
											/>
										))}
									</div>
								))}
							</div>
						) : null}
					</RadioGroup>
				)}

				{issued ? (
					<div className="bg-muted/50 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-sm">
						<span>
							Emitido. Código: <strong>{issued.code}</strong>
						</span>
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={downloading}
							onClick={() => void downloadIssued()}
						>
							{downloading ? (
								<Loader2 className="animate-spin" />
							) : (
								<Download />
							)}
							{downloading ? "Baixando…" : "Baixar PDF"}
						</Button>
					</div>
				) : null}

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
		</Card>
	);
}
