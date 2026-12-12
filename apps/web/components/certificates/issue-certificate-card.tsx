"use client";

import { useMemo, useState } from "react";

import { Award, Download, ShieldCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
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
import { Separator } from "@/components/ui/separator";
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
	/** Documentos que a emissão marca como substituídos (só o total substitui). */
	supersedes: number;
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

/**
 * O que o documento cobre, em uma linha. As atividades não têm descrição: elas
 * ficam sob um título de seção, e o nome da atividade já é o rótulo.
 */
function describe(
	option: Option,
	overlapPolicy: "allow" | "block",
): string | null {
	if (option.scope === "activity") return null;
	if (option.scope === "reception") {
		return "Só as horas de presença no evento (credenciamento), sem as atividades.";
	}
	if (option.kind === "speaker") {
		return overlapPolicy === "block"
			? "Todas as atividades em que você palestrou. Depois dele, não dá mais para emitir os certificados de palestra por atividade."
			: "Todas as atividades em que você palestrou.";
	}
	if (option.kind === "monitor") {
		return overlapPolicy === "block"
			? "Todas as atividades em que você monitorou. Depois dele, não dá mais para emitir os certificados de monitoria por atividade."
			: "Todas as atividades em que você monitorou.";
	}
	return overlapPolicy === "block"
		? "Tudo o que você fez no evento: as atividades assistidas e as horas de participação. É definitivo: depois dele, você não pode mais emitir os certificados por atividade nem o de participação no evento."
		: "Tudo o que você fez no evento: as atividades assistidas e as horas de participação.";
}

/**
 * Uma linha do grupo de opções. O documento oficial dispensa a borda porque
 * já está dentro do painel destacado; as partes usam a borda padrão.
 */
function OptionRow({
	option,
	overlapPolicy,
	bordered = true,
}: {
	option: Option;
	overlapPolicy: "allow" | "block";
	bordered?: boolean;
}) {
	const key = optionKey(option);
	const description = describe(option, overlapPolicy);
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
	const [ackSupersede, setAckSupersede] = useState(false);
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

	const {
		minimumWorkload,
		receptionNeedsActivity,
		totalMinutes,
		overlapPolicy,
	} = offer.data;
	const eligible = options.filter((option) => option.eligible);
	// Total e partes ao mesmo tempo: os documentos se sobrepõem, e quem somar
	// os PDFs duplica as horas.
	const showOverlapNotice =
		eligible.some((option) => option.scope === "event") &&
		eligible.some((option) => option.scope !== "event");
	// Emitir o total fecha as partes: a confirmação é obrigatória, com ou sem
	// documento já emitido, porque a decisão não tem volta.
	const closesOthers = Boolean(chosen?.closesOtherOptions);
	const requiresAck = closesOthers || (chosen?.supersedes ?? 0) > 0;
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
					Escolha o documento, confira seus dados e emita. Carga total
					apurada: {formatWorkloadMinutes(totalMinutes)}.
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
							setAckSupersede(false);
						}}
						className="flex flex-col gap-3"
					>
						{official.length > 0 ? (
							<div className="border-primary/40 bg-primary/5 flex flex-col gap-3 rounded-lg border p-3">
								<div className="flex flex-wrap items-center gap-2">
									<ShieldCheck className="text-primary h-4 w-4" />
									<span className="text-primary text-xs font-semibold tracking-wide uppercase">
										Documento oficial
									</span>
									<Badge
										variant="outline"
										className="border-primary/40 text-primary ml-auto"
									>
										Cobre o evento inteiro
									</Badge>
								</div>
								{official.map((option) => (
									<OptionRow
										key={optionKey(option)}
										option={option}
										overlapPolicy={overlapPolicy}
										bordered={false}
									/>
								))}
								{chosen !== null &&
								chosen.scope === "event" &&
								requiresAck ? (
									<div className="border-warning/30 bg-warning/5 flex flex-col gap-2 rounded-md border p-3 text-sm">
										<p className="font-medium">
											{closesOthers
												? "Este é o último certificado que você vai poder emitir neste evento"
												: "Isso substitui documentos já emitidos"}
										</p>
										{closesOthers ? (
											<p>
												O total do evento cobre tudo,
												então o evento não emite mais de
												um documento por pessoa: depois
												de emitir este, você{" "}
												<strong>
													não vai conseguir emitir os
													certificados por atividade
													nem o de participação no
													evento
												</strong>
												. É uma decisão sem volta —
												confira a carga e o nome antes.
											</p>
										) : null}
										{chosen.supersedes > 0 ? (
											<p>
												{chosen.supersedes} documento(s)
												seu(s) deste evento já
												emitido(s) passam a constar como
												substituídos: continuam
												consultáveis na verificação
												pública, apontando para este.
											</p>
										) : null}
										<label className="flex items-start gap-2">
											<input
												type="checkbox"
												className="mt-0.5"
												checked={ackSupersede}
												onChange={(event) =>
													setAckSupersede(
														event.target.checked,
													)
												}
											/>
											<span>
												{closesOthers
													? "Entendo que, ao emitir o total do evento, não poderei emitir os outros certificados deste evento."
													: "Entendo que os documentos anteriores serão marcados como substituídos."}
											</span>
										</label>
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
										overlapPolicy={overlapPolicy}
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
												overlapPolicy={overlapPolicy}
											/>
										))}
									</div>
								))}
							</div>
						) : null}
					</RadioGroup>
				)}

				{showOverlapNotice ? (
					<Alert>
						<TriangleAlert />
						<AlertTitle>
							Um documento não some com o outro
						</AlertTitle>
						<AlertDescription>
							O total do evento já inclui as atividades e as horas
							de participação. Apresente um ou outro; somar as
							cargas dos dois PDFs duplica suas horas.
						</AlertDescription>
					</Alert>
				) : null}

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
							!chosen ||
							!chosen.eligible ||
							issue.isPending ||
							(requiresAck && !ackSupersede)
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
