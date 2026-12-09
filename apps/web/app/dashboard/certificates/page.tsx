"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { toast } from "sonner";

import type { RouterOutput } from "@verific/api";
import { buildWorkloadBreakdown } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

import { CertificateGuideDialog } from "@/components/certificates/certificate-guide-dialog";
import { ReissueCertificateDialog } from "@/components/certificates/reissue-certificate-dialog";
import { RevokeCertificateDialog } from "@/components/certificates/revoke-certificate-dialog";
import { useDashboard } from "@/components/dashboard/dashboard-context";

import { useDialogTarget } from "@/hooks/use-dialog-target";
import { trpc } from "@/lib/trpc/react";

const KIND_LABELS = {
	participant: "Participante",
	monitor: "Monitor",
	speaker: "Palestrante",
} as const;

const SCOPE_LABELS = {
	event: "Evento inteiro",
	activity: "Por atividade",
} as const;

interface RowOverride {
	holderName?: string;
	workloadMinutes?: number;
	roleLabel?: string;
	activityTitle?: string;
}

type IssuedCertificate = NonNullable<RouterOutput["listCertificates"]>[number];

export default function CertificatesPage() {
	const { projectId, can } = useDashboard();
	const utils = trpc.useUtils();
	const router = useRouter();
	const [exporting, setExporting] = useState(false);
	const [kind, setKind] = useState<"participant" | "monitor" | "speaker">(
		"participant",
	);
	const [scope, setScope] = useState<"event" | "activity">("event");
	const [activityId, setActivityId] = useState<string>("");
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [search, setSearch] = useState("");
	const [overrides, setOverrides] = useState<Record<string, RowOverride>>({});
	const [showOnlyOverflow, setShowOnlyOverflow] = useState(false);
	const [acknowledgeSupersede, setAcknowledgeSupersede] = useState(false);
	const reissueDialog = useDialogTarget<IssuedCertificate>();
	const revokeDialog = useDialogTarget<IssuedCertificate>();

	const activities = trpc.listCertificateActivities.useQuery({ projectId });
	const settings = trpc.getCertificateSettings.useQuery({ projectId });
	const preview = trpc.getCertificateIssuancePreview.useQuery(
		{
			projectId,
			kind,
			scope,
			activityId: scope === "activity" ? activityId : null,
		},
		{
			enabled: scope === "event" || Boolean(activityId),
			refetchOnWindowFocus: false,
		},
	);
	const issued = trpc.listCertificates.useQuery({
		projectId,
		kind,
		scope,
		activityId: scope === "activity" ? activityId || undefined : undefined,
	});

	const issue = trpc.issueCertificates.useMutation({
		onSuccess: async (result) => {
			setSelected(new Set());
			setOverrides({});
			setAcknowledgeSupersede(false);
			await Promise.all([
				utils.getCertificateIssuancePreview.invalidate(),
				utils.listCertificates.invalidate(),
			]);
			const superseded =
				result.supersededActivityCertificates > 0
					? ` ${result.supersededActivityCertificates} certificado(s) por atividade substituído(s).`
					: "";
			toast.success(
				`${result.issued} certificado(s) emitido(s); ${result.skipped} ignorado(s).${superseded}`,
			);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível emitir.");
		},
	});

	const revoke = trpc.revokeCertificate.useMutation({
		onSuccess: async () => {
			await utils.listCertificates.invalidate();
			revokeDialog.close();
			toast.success("Certificado revogado.");
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível revogar.");
		},
	});

	const reissue = trpc.reissueCertificate.useMutation({
		onSuccess: async () => {
			await Promise.all([
				utils.listCertificates.invalidate(),
				utils.getCertificateIssuancePreview.invalidate(),
			]);
			reissueDialog.close();
			toast.success("Certificado reemitido.");
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível reemitir.");
		},
	});
	const updateDisplayName = trpc.updateParticipantDisplayName.useMutation({
		onSuccess: async () => {
			await utils.getCertificateIssuancePreview.invalidate();
			toast.success("Nome por evento atualizado.");
		},
		onError: (error) => toast.error(error.message),
	});
	const startExport = trpc.startCertificateExport.useMutation();

	async function downloadCsv() {
		try {
			const result = await utils.exportCertificatesCsv.fetch({
				projectId,
				kind,
				scope,
				activityId:
					scope === "activity" ? activityId || undefined : undefined,
			});
			const blob = new Blob([result.csv], {
				type: "text/csv;charset=utf-8",
			});
			const url = URL.createObjectURL(blob);
			const link = document.createElement("a");
			link.href = url;
			link.download = result.fileName;
			link.click();
			URL.revokeObjectURL(url);
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Falha ao exportar CSV.",
			);
		}
	}

	async function startZipExport() {
		setExporting(true);
		try {
			const result = await startExport.mutateAsync({
				projectId,
				kind,
				scope,
				activityId:
					scope === "activity" ? activityId || undefined : undefined,
			});
			toast.success(
				`Exportação iniciada (${result.total} certificados).`,
			);
			router.push(`/dashboard/certificates/exports/${result.exportId}`);
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Falha ao exportar ZIP.",
			);
		} finally {
			setExporting(false);
		}
	}

	const candidates = useMemo(() => {
		const all = preview.data?.candidates ?? [];
		const query = search.trim().toLowerCase();
		return all.filter((candidate) => {
			if (showOnlyOverflow && !candidate.hasOverflow) {
				return false;
			}
			if (!query) return true;
			return (
				candidate.holderName.toLowerCase().includes(query) ||
				(candidate.activityTitle ?? "").toLowerCase().includes(query) ||
				candidate.roleLabel.toLowerCase().includes(query)
			);
		});
	}, [preview.data, search, showOnlyOverflow]);

	const eligible = useMemo(
		() => candidates.filter((candidate) => candidate.eligible),
		[candidates],
	);
	const overflowCount = useMemo(
		() => candidates.filter((candidate) => candidate.hasOverflow).length,
		[candidates],
	);
	const selectedEligible = useMemo(
		() =>
			eligible.filter((candidate) => selected.has(candidate.userId))
				.length,
		[eligible, selected],
	);
	const overlapPolicy = settings.data?.settings.overlapPolicy ?? "allow";
	const supersedeCount = useMemo(() => {
		if (overlapPolicy !== "block" || scope !== "event") return 0;
		return eligible.reduce(
			(total, candidate) =>
				selected.has(candidate.userId)
					? total + candidate.overlap.activityCertificateIds.length
					: total,
			0,
		);
	}, [eligible, overlapPolicy, scope, selected]);
	const requiresSupersedeAcknowledgement = supersedeCount > 0;
	const canIssue =
		selectedEligible > 0 &&
		!issue.isPending &&
		(!requiresSupersedeAcknowledgement || acknowledgeSupersede);

	const keyFor = (userId: string, activityId: string | null) =>
		`${userId}::${activityId ?? "event"}`;

	const allowedActivityIds =
		settings.data?.settings.perActivityParticipantActivityIds ?? [];

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">Certificados</h1>
					<p className="text-muted-foreground text-sm">
						Confira a carga horária calculada, selecione as pessoas
						e emita. Os dados são gravados no momento da emissão.
						{overflowCount > 0 ? (
							<span className="text-amber-600">
								{" "}
								{overflowCount} com texto estourando — ajuste no
								modelo ou nos overrides.
							</span>
						) : null}
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
					<CertificateGuideDialog
						archived={preview.data?.project.isArchived ?? undefined}
					/>
					<Button asChild variant="outline">
						<Link href="/dashboard/certificates/signatures">
							Assinaturas
						</Link>
					</Button>
					<Button
						variant="outline"
						disabled={exporting}
						onClick={() => void downloadCsv()}
					>
						Exportar CSV
					</Button>
					<Button
						variant="outline"
						disabled={exporting}
						onClick={() => void startZipExport()}
					>
						{exporting ? "Preparando…" : "Exportar ZIP"}
					</Button>
					<Button asChild variant="outline">
						<Link
							href={`/dashboard/certificates/templates/${kind}`}
						>
							Editar modelo
						</Link>
					</Button>
				</div>
			</div>

			{preview.data && !preview.data.project.isArchived ? (
				<div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
					<span>
						O evento ainda não está arquivado. Arquive para congelar
						os dados e liberar a emissão.
					</span>
					<Button asChild size="sm" variant="outline">
						<Link href="/dashboard/settings/preferences">
							Arquivar evento
						</Link>
					</Button>
				</div>
			) : null}

			<Card>
				<CardHeader>
					<CardTitle>Emissão</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<div className="grid gap-3 sm:grid-cols-4">
						<div className="flex flex-col gap-1.5 text-sm">
							<Label htmlFor="certificate-kind">Tipo</Label>
							<Select
								value={kind}
								onValueChange={(value) => {
									setKind(value as typeof kind);
									setSelected(new Set());
									setOverrides({});
									setAcknowledgeSupersede(false);
								}}
							>
								<SelectTrigger
									id="certificate-kind"
									className="w-full"
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{Object.entries(KIND_LABELS).map(
										([value, label]) => (
											<SelectItem
												key={value}
												value={value}
											>
												{label}
											</SelectItem>
										),
									)}
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-1.5 text-sm">
							<Label htmlFor="certificate-scope">Escopo</Label>
							<Select
								value={scope}
								onValueChange={(value) => {
									setScope(value as typeof scope);
									setSelected(new Set());
									setOverrides({});
									setAcknowledgeSupersede(false);
								}}
							>
								<SelectTrigger
									id="certificate-scope"
									className="w-full"
								>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{Object.entries(SCOPE_LABELS).map(
										([value, label]) => (
											<SelectItem
												key={value}
												value={value}
											>
												{label}
											</SelectItem>
										),
									)}
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-1.5 text-sm">
							<Label htmlFor="certificate-activity">
								Atividade
							</Label>
							<Select
								value={activityId || "__none"}
								disabled={scope !== "activity"}
								onValueChange={(value) => {
									setActivityId(
										value === "__none" ? "" : value,
									);
									setSelected(new Set());
									setOverrides({});
								}}
							>
								<SelectTrigger
									id="certificate-activity"
									className="w-full"
								>
									<SelectValue placeholder="Selecione…" />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="__none">
										Selecione…
									</SelectItem>
									{(activities.data ?? []).map((activity) => (
										<SelectItem
											key={activity.id}
											value={activity.id}
										>
											{activity.name}
											{kind === "participant" &&
											!allowedActivityIds.includes(
												activity.id,
											)
												? " (não habilitada)"
												: ""}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-1.5 text-sm">
							<Label htmlFor="certificate-search">Buscar</Label>
							<Input
								id="certificate-search"
								value={search}
								onChange={(event) =>
									setSearch(event.target.value)
								}
								placeholder="Nome, atividade, função…"
							/>
						</div>
					</div>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={showOnlyOverflow}
							onChange={(event) =>
								setShowOnlyOverflow(event.target.checked)
							}
						/>
						Somente com estouro de texto ({overflowCount})
					</label>

					{scope === "activity" && !activityId ? (
						<p className="text-muted-foreground text-sm">
							Selecione uma atividade para ver os elegíveis.
						</p>
					) : preview.isPending ? (
						<p className="text-muted-foreground text-sm">
							Calculando cargas horárias…
						</p>
					) : preview.isError ? (
						<p className="text-destructive text-sm">
							Não foi possível carregar a prévia. Verifique se o
							modelo está pronto (bloco de verificação).
						</p>
					) : (
						<>
							<div className="flex flex-wrap items-center gap-2">
								<Button
									variant="outline"
									size="sm"
									onClick={() =>
										setSelected(
											new Set(
												eligible.map(
													(candidate) =>
														candidate.userId,
												),
											),
										)
									}
								>
									Selecionar elegíveis ({eligible.length})
								</Button>
								<Button
									variant="outline"
									size="sm"
									onClick={() => setSelected(new Set())}
								>
									Limpar
								</Button>
								<Button
									disabled={!canIssue}
									onClick={() =>
										issue.mutate({
											projectId,
											kind,
											scope,
											activityId:
												scope === "activity"
													? activityId
													: null,
											rows: eligible
												.filter((candidate) =>
													selected.has(
														candidate.userId,
													),
												)
												.map((candidate) => {
													const override =
														overrides[
															keyFor(
																candidate.userId,
																candidate.activityId,
															)
														];
													return {
														userId: candidate.userId,
														...(override?.holderName
															? {
																	holderName:
																		override.holderName,
																}
															: {}),
														...(override?.workloadMinutes !==
														undefined
															? {
																	workloadMinutes:
																		override.workloadMinutes,
																}
															: {}),
														...(override?.roleLabel
															? {
																	roleLabel:
																		override.roleLabel,
																}
															: {}),
														...(override?.activityTitle
															? {
																	activityTitle:
																		override.activityTitle,
																}
															: {}),
													};
												}),
										})
									}
								>
									{issue.isPending
										? "Emitindo…"
										: `Emitir ${selectedEligible}`}
								</Button>
							</div>

							{requiresSupersedeAcknowledgement ? (
								<label className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm">
									<input
										type="checkbox"
										className="mt-0.5"
										checked={acknowledgeSupersede}
										onChange={(event) =>
											setAcknowledgeSupersede(
												event.target.checked,
											)
										}
									/>
									<span>
										Ao emitir o certificado geral,{" "}
										{supersedeCount} certificado(s) por
										atividade serão substituídos. Eles
										deixam de ser válidos e passam a apontar
										para o novo certificado.
									</span>
								</label>
							) : null}

							<div className="overflow-x-auto rounded-md border">
								<table className="w-full text-sm">
									<thead className="bg-muted/50 text-left">
										<tr>
											<th className="w-10 p-3" />
											<th className="p-3">Nome</th>
											<th className="p-3">Carga</th>
											<th className="p-3">Função</th>
											<th className="p-3">Situação</th>
										</tr>
									</thead>
									<tbody>
										{candidates.map((candidate) => {
											const key = keyFor(
												candidate.userId,
												candidate.activityId,
											);
											const override =
												overrides[key] ?? {};
											const hasOverflow = Boolean(
												candidate.hasOverflow,
											);
											const effectiveTotal =
												override.workloadMinutes ??
												candidate.workloadMinutes;
											const breakdown =
												buildWorkloadBreakdown({
													activities:
														candidate.activities,
													reception:
														candidate.reception,
													workloadMinutes:
														effectiveTotal,
													overrides:
														override.workloadMinutes !==
														undefined
															? {
																	workloadMinutes:
																		override.workloadMinutes,
																}
															: {},
												});
											return (
												<tr
													key={key}
													className="border-t align-top"
												>
													<td className="p-3">
														<input
															type="checkbox"
															disabled={
																!candidate.eligible
															}
															checked={selected.has(
																candidate.userId,
															)}
															onChange={(
																event,
															) => {
																const next =
																	new Set(
																		selected,
																	);
																if (
																	event.target
																		.checked
																) {
																	next.add(
																		candidate.userId,
																	);
																} else {
																	next.delete(
																		candidate.userId,
																	);
																}
																setSelected(
																	next,
																);
															}}
														/>
													</td>
													<td className="p-3">
														<p className="font-medium">
															{override.holderName ||
																candidate.holderName}
															{hasOverflow ? (
																<span
																	className="ml-2 rounded bg-amber-100 px-1 text-xs text-amber-800"
																	title="Texto estoura mesmo no tamanho mínimo"
																>
																	estouro
																</span>
															) : null}
														</p>
														{candidate.activityTitle ? (
															<p className="text-muted-foreground text-xs">
																{
																	candidate.activityTitle
																}
															</p>
														) : null}
														<details className="mt-1">
															<summary className="text-primary cursor-pointer text-xs">
																Corrigir nesta
																emissão
															</summary>
															<div className="mt-2 grid gap-1">
																<Input
																	placeholder="Nome corrigido"
																	defaultValue={
																		candidate.holderName
																	}
																	onBlur={(
																		event,
																	) =>
																		setOverrides(
																			(
																				current,
																			) => ({
																				...current,
																				[key]: {
																					...current[
																						key
																					],
																					holderName:
																						event.target.value.trim() ||
																						undefined,
																				},
																			}),
																		)
																	}
																/>
																<div className="flex gap-1">
																	<Input
																		type="number"
																		placeholder="Carga (min)"
																		defaultValue={
																			candidate.workloadMinutes
																		}
																		onBlur={(
																			event,
																		) => {
																			const value =
																				Number(
																					event
																						.target
																						.value,
																				);
																			setOverrides(
																				(
																					current,
																				) => ({
																					...current,
																					[key]: {
																						...current[
																							key
																						],
																						workloadMinutes:
																							Number.isFinite(
																								value,
																							)
																								? value
																								: undefined,
																					},
																				}),
																			);
																		}}
																	/>
																	<Input
																		placeholder="Função"
																		defaultValue={
																			candidate.roleLabel
																		}
																		onBlur={(
																			event,
																		) =>
																			setOverrides(
																				(
																					current,
																				) => ({
																					...current,
																					[key]: {
																						...current[
																							key
																						],
																						roleLabel:
																							event.target.value.trim() ||
																							undefined,
																					},
																				}),
																			)
																		}
																	/>
																</div>
																{scope ===
																"activity" ? (
																	<Input
																		placeholder="Título da atividade"
																		defaultValue={
																			candidate.activityTitle ??
																			""
																		}
																		onBlur={(
																			event,
																		) =>
																			setOverrides(
																				(
																					current,
																				) => ({
																					...current,
																					[key]: {
																						...current[
																							key
																						],
																						activityTitle:
																							event.target.value.trim() ||
																							undefined,
																					},
																				}),
																			)
																		}
																	/>
																) : null}
																{!preview.data
																	?.project
																	.isArchived &&
																can(
																	"participants.manage",
																) ? (
																	<button
																		type="button"
																		className="text-primary text-left text-xs underline"
																		onClick={() =>
																			updateDisplayName.mutate(
																				{
																					participantId:
																						candidate.participantId,
																					displayName:
																						override.holderName ||
																						candidate.holderName,
																				},
																			)
																		}
																	>
																		Salvar
																		nome por
																		evento
																	</button>
																) : null}
															</div>
														</details>
													</td>
													<td className="p-3">
														{formatWorkloadMinutes(
															effectiveTotal,
														)}
														<p className="text-muted-foreground text-xs">
															{
																candidate
																	.activities
																	.length
															}{" "}
															ativ.
														</p>
														{breakdown.length >
														0 ? (
															<details className="mt-1">
																<summary className="text-primary cursor-pointer text-xs">
																	Como foi
																	calculada
																</summary>
																<ul className="mt-1 flex flex-col gap-0.5">
																	{breakdown.map(
																		(
																			line,
																		) => (
																			<li
																				key={
																					line.key
																				}
																				className="text-muted-foreground text-xs"
																			>
																				{
																					line.label
																				}{" "}
																				—{" "}
																				{formatWorkloadMinutes(
																					line.minutes,
																				)}
																				{line.meta
																					? ` (${line.meta})`
																					: ""}
																			</li>
																		),
																	)}
																</ul>
																{override.workloadMinutes !==
																undefined ? (
																	<p className="text-muted-foreground mt-1 text-xs">
																		Total
																		ajustado
																		manualmente
																		para{" "}
																		{formatWorkloadMinutes(
																			override.workloadMinutes,
																		)}
																		.
																	</p>
																) : null}
																{candidate
																	.notCountedActivities
																	.length >
																0 ? (
																	<p className="text-muted-foreground mt-1 text-xs">
																		Inscritas
																		sem
																		presença
																		(não
																		contam):{" "}
																		{candidate.notCountedActivities
																			.map(
																				(
																					activity,
																				) =>
																					activity.title,
																			)
																			.join(
																				", ",
																			)}
																	</p>
																) : null}
															</details>
														) : null}
														{scope === "event" &&
														candidate.overlap
															.activityCertificateIds
															.length > 0 ? (
															<p className="mt-1 text-xs text-amber-600">
																{
																	candidate
																		.overlap
																		.activityCertificateIds
																		.length
																}{" "}
																certificado(s)
																por atividade já
																emitido(s).
															</p>
														) : null}
														{scope === "activity" &&
														candidate.overlap
															.hasEventCertificate ? (
															<p className="text-muted-foreground mt-1 text-xs">
																Carga já
																incluída no
																certificado
																geral.
															</p>
														) : null}
													</td>
													<td className="p-3 text-xs">
														{override.roleLabel ||
															candidate.roleLabel}
													</td>
													<td className="p-3">
														{candidate.eligible
															? "Elegível"
															: (candidate.reason ??
																"Inelegível")}
													</td>
												</tr>
											);
										})}
										{candidates.length === 0 ? (
											<tr>
												<td
													colSpan={5}
													className="text-muted-foreground p-4 text-center"
												>
													Nenhuma pessoa elegível com
													os filtros atuais.
												</td>
											</tr>
										) : null}
									</tbody>
								</table>
							</div>
						</>
					)}
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Emitidos</CardTitle>
				</CardHeader>
				<CardContent className="overflow-x-auto rounded-md border">
					<table className="w-full text-sm">
						<thead className="bg-muted/50 text-left">
							<tr>
								<th className="p-3">Nome</th>
								<th className="p-3">Tipo</th>
								<th className="p-3">Carga</th>
								<th className="p-3">Código</th>
								<th className="p-3">Ações</th>
							</tr>
						</thead>
						<tbody>
							{(issued.data ?? []).map((certificate) => {
								const breakdown = buildWorkloadBreakdown(
									certificate.snapshot,
								);
								return (
									<tr
										key={certificate.id}
										className="border-t"
									>
										<td className="p-3 font-medium">
											{certificate.snapshot.holderName}
										</td>
										<td className="p-3">
											{certificate.kind}
											{certificate.activity
												? ` · ${certificate.activity.name}`
												: ""}
										</td>
										<td className="p-3">
											{formatWorkloadMinutes(
												certificate.snapshot
													.workloadMinutes,
											)}
											{breakdown.length > 0 ? (
												<details className="mt-1">
													<summary className="text-primary cursor-pointer text-xs">
														Como foi calculada
													</summary>
													<ul className="mt-1 flex flex-col gap-0.5">
														{breakdown.map(
															(line) => (
																<li
																	key={
																		line.key
																	}
																	className="text-muted-foreground text-xs"
																>
																	{line.label}{" "}
																	—{" "}
																	{formatWorkloadMinutes(
																		line.minutes,
																	)}
																	{line.meta
																		? ` (${line.meta})`
																		: ""}
																</li>
															),
														)}
													</ul>
												</details>
											) : null}
										</td>
										<td className="p-3 font-mono text-xs">
											{certificate.code}
										</td>
										<td className="flex gap-2 p-3">
											<a
												className="text-primary underline"
												href={`/api/certificates/${certificate.id}/pdf`}
											>
												Baixar
											</a>
											<button
												type="button"
												className="text-primary underline"
												onClick={() => {
													reissueDialog.openWith(
														certificate,
													);
												}}
											>
												Reemitir
											</button>
											<button
												type="button"
												className="text-destructive underline"
												onClick={() => {
													revokeDialog.openWith(
														certificate,
													);
												}}
											>
												Revogar
											</button>
										</td>
									</tr>
								);
							})}
						</tbody>
					</table>
				</CardContent>
			</Card>

			<ReissueCertificateDialog
				open={reissueDialog.open}
				onOpenChange={reissueDialog.onOpenChange}
				certificate={reissueDialog.target}
				isPending={reissue.isPending}
				onSubmit={(override) => {
					if (!reissueDialog.target) return;
					reissue.mutate({
						projectId,
						certificateId: reissueDialog.target.id,
						...override,
					});
				}}
			/>
			<RevokeCertificateDialog
				open={revokeDialog.open}
				onOpenChange={revokeDialog.onOpenChange}
				certificate={revokeDialog.target}
				isPending={revoke.isPending}
				onSubmit={(reason) => {
					if (!revokeDialog.target) return;
					revoke.mutate({
						projectId,
						certificateId: revokeDialog.target.id,
						reason,
					});
				}}
			/>
		</div>
	);
}
