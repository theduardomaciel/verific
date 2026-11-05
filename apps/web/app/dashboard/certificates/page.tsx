"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { toast } from "sonner";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { useDashboard } from "@/components/dashboard/dashboard-context";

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

export default function CertificatesPage() {
	const { projectId } = useDashboard();
	const utils = trpc.useUtils();
	const router = useRouter();
	const [exporting, setExporting] = useState(false);
	const [kind, setKind] = useState<"participant" | "monitor" | "speaker">(
		"participant",
	);
	const [scope, setScope] = useState<"event" | "activity">("event");
	const [activityId, setActivityId] = useState<string>("");
	const [selected, setSelected] = useState<Set<string>>(new Set());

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
			await Promise.all([
				utils.getCertificateIssuancePreview.invalidate(),
				utils.listCertificates.invalidate(),
			]);
			toast.success(
				`${result.issued} certificado(s) emitido(s); ${result.skipped} ignorado(s).`,
			);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível emitir.");
		},
	});

	const revoke = trpc.revokeCertificate.useMutation({
		onSuccess: async () => {
			await utils.listCertificates.invalidate();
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
			toast.success("Certificado reemitido.");
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível reemitir.");
		},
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

	const candidates = preview.data?.candidates ?? [];
	const eligible = useMemo(
		() => candidates.filter((candidate) => candidate.eligible),
		[candidates],
	);
	const selectedEligible = useMemo(
		() =>
			eligible.filter((candidate) => selected.has(candidate.userId))
				.length,
		[eligible, selected],
	);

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
					</p>
				</div>
				<div className="flex flex-wrap gap-2">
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

			<Card>
				<CardHeader>
					<CardTitle>Emissão</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<div className="grid gap-3 sm:grid-cols-3">
						<label className="flex flex-col gap-1 text-sm">
							Tipo
							<select
								className="border-input bg-background h-9 rounded-md border px-3"
								value={kind}
								onChange={(event) => {
									setKind(
										event.target.value as
											| "participant"
											| "monitor"
											| "speaker",
									);
									setSelected(new Set());
								}}
							>
								{Object.entries(KIND_LABELS).map(
									([value, label]) => (
										<option key={value} value={value}>
											{label}
										</option>
									),
								)}
							</select>
						</label>
						<label className="flex flex-col gap-1 text-sm">
							Escopo
							<select
								className="border-input bg-background h-9 rounded-md border px-3"
								value={scope}
								onChange={(event) => {
									setScope(
										event.target.value as
											| "event"
											| "activity",
									);
									setSelected(new Set());
								}}
							>
								{Object.entries(SCOPE_LABELS).map(
									([value, label]) => (
										<option key={value} value={value}>
											{label}
										</option>
									),
								)}
							</select>
						</label>
						<label className="flex flex-col gap-1 text-sm">
							Atividade
							<select
								className="border-input bg-background h-9 rounded-md border px-3 disabled:opacity-50"
								value={activityId}
								disabled={scope !== "activity"}
								onChange={(event) => {
									setActivityId(event.target.value);
									setSelected(new Set());
								}}
							>
								<option value="">Selecione…</option>
								{(activities.data ?? []).map((activity) => (
									<option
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
									</option>
								))}
							</select>
						</label>
					</div>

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
							Não foi possível carregar a prévia.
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
									disabled={
										selectedEligible === 0 ||
										issue.isPending
									}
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
												.map((candidate) => ({
													userId: candidate.userId,
												})),
										})
									}
								>
									{issue.isPending
										? "Emitindo…"
										: `Emitir ${selectedEligible}`}
								</Button>
							</div>

							<div className="overflow-x-auto rounded-md border">
								<table className="w-full text-sm">
									<thead className="bg-muted/50 text-left">
										<tr>
											<th className="w-10 p-3" />
											<th className="p-3">Nome</th>
											<th className="p-3">Carga</th>
											<th className="p-3">Atividades</th>
											<th className="p-3">Situação</th>
										</tr>
									</thead>
									<tbody>
										{candidates.map((candidate) => (
											<tr
												key={`${candidate.userId}-${candidate.activityId ?? "event"}`}
												className="border-t"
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
														onChange={(event) => {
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
															setSelected(next);
														}}
													/>
												</td>
												<td className="p-3 font-medium">
													{candidate.holderName}
												</td>
												<td className="p-3">
													{formatWorkloadMinutes(
														candidate.workloadMinutes,
													)}
												</td>
												<td className="text-muted-foreground p-3">
													{
														candidate.activities
															.length
													}
												</td>
												<td className="p-3">
													{candidate.eligible
														? "Elegível"
														: (candidate.reason ??
															"Inelegível")}
												</td>
											</tr>
										))}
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
							{(issued.data ?? []).map((certificate) => (
								<tr key={certificate.id} className="border-t">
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
												const name = window.prompt(
													"Nome corrigido (deixe vazio para manter):",
													certificate.snapshot
														.holderName,
												);
												if (name === null) return;
												const workload = window.prompt(
													"Carga horária em minutos:",
													String(
														certificate.snapshot
															.workloadMinutes,
													),
												);
												if (workload === null) return;
												const role = window.prompt(
													"Função no certificado:",
													certificate.snapshot
														.roleLabel,
												);
												if (role === null) return;
												const title = window.prompt(
													"Título da atividade (se houver):",
													certificate.snapshot
														.activities[0]?.title ??
														"",
												);
												if (title === null) return;
												reissue.mutate({
													projectId,
													certificateId:
														certificate.id,
													holderName:
														name.trim() ||
														undefined,
													workloadMinutes:
														workload.trim() === ""
															? undefined
															: Number(workload),
													roleLabel:
														role.trim() ||
														undefined,
													activityTitle:
														title.trim() ||
														undefined,
												});
											}}
										>
											Reemitir
										</button>
										<button
											type="button"
											className="text-destructive underline"
											onClick={() => {
												const reason = window.prompt(
													"Motivo da revogação:",
												);
												if (!reason) return;
												revoke.mutate({
													projectId,
													certificateId:
														certificate.id,
													reason,
												});
											}}
										>
											Revogar
										</button>
									</td>
								</tr>
							))}
							{(issued.data ?? []).length === 0 ? (
								<tr>
									<td
										colSpan={5}
										className="text-muted-foreground p-4 text-center"
									>
										Nenhum certificado emitido com estes
										filtros.
									</td>
								</tr>
							) : null}
						</tbody>
					</table>
				</CardContent>
			</Card>
		</div>
	);
}
