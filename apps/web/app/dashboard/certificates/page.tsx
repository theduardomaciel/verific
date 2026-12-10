"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
	Ban,
	Calculator,
	Download,
	FileArchive,
	Loader2,
	RotateCw,
} from "lucide-react";
import { toast } from "sonner";

import type { RouterOutput } from "@verific/api";
import { buildWorkloadBreakdown } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
	Pagination,
	PaginationContent,
	PaginationEllipsis,
	PaginationItem,
	PaginationLink,
	PaginationNext,
	PaginationPrevious,
} from "@/components/ui/pagination";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
	CertificateBreakdownDialog,
	type CertificateBreakdownTarget,
} from "@/components/certificates/certificate-breakdown-dialog";
import { CertificateGuideDialog } from "@/components/certificates/certificate-guide-dialog";
import { ReissueCertificateDialog } from "@/components/certificates/reissue-certificate-dialog";
import { RevokeCertificateDialog } from "@/components/certificates/revoke-certificate-dialog";
import { useDashboard } from "@/components/dashboard/dashboard-context";

import { useDebounce } from "@/hooks/use-debounce";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { trpc } from "@/lib/trpc/react";

const CANDIDATES_PAGE_SIZE = 10;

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
type CertificateCandidate = NonNullable<
	RouterOutput["getCertificateIssuancePreview"]
>["candidates"][number];

function candidatePageItems(currentPage: number, totalPages: number) {
	const pages: Array<number | "ellipsis"> = [];

	if (totalPages <= 7) {
		for (let page = 1; page <= totalPages; page += 1) {
			pages.push(page);
		}
		return pages;
	}

	pages.push(1);
	if (currentPage > 4) pages.push("ellipsis");

	for (
		let page = Math.max(2, currentPage - 1);
		page <= Math.min(totalPages - 1, currentPage + 1);
		page += 1
	) {
		pages.push(page);
	}

	if (currentPage < totalPages - 3) pages.push("ellipsis");
	pages.push(totalPages);

	return pages;
}

function CandidatesPagination({
	currentPage,
	totalPages,
	onPageChange,
}: {
	currentPage: number;
	totalPages: number;
	onPageChange: (page: number) => void;
}) {
	return (
		<Pagination className="justify-start sm:justify-end">
			<PaginationContent>
				<PaginationItem>
					<PaginationPrevious
						href="#"
						className={
							currentPage <= 1
								? "pointer-events-none opacity-50"
								: ""
						}
						onClick={(event) => {
							event.preventDefault();
							if (currentPage > 1) onPageChange(currentPage - 1);
						}}
					/>
				</PaginationItem>
				{candidatePageItems(currentPage, totalPages).map((page) =>
					page === "ellipsis" ? (
						<PaginationItem key={`ellipsis-${page}`}>
							<PaginationEllipsis />
						</PaginationItem>
					) : (
						<PaginationItem key={page}>
							<PaginationLink
								href="#"
								isActive={page === currentPage}
								onClick={(event) => {
									event.preventDefault();
									if (page !== currentPage)
										onPageChange(page);
								}}
							>
								{page}
							</PaginationLink>
						</PaginationItem>
					),
				)}
				<PaginationItem>
					<PaginationNext
						href="#"
						className={
							currentPage >= totalPages
								? "pointer-events-none opacity-50"
								: ""
						}
						onClick={(event) => {
							event.preventDefault();
							if (currentPage < totalPages) {
								onPageChange(currentPage + 1);
							}
						}}
					/>
				</PaginationItem>
			</PaginationContent>
		</Pagination>
	);
}

function PreviewTableSkeleton() {
	return (
		<div className="overflow-hidden">
			<div className="bg-muted/50 flex items-center gap-3 px-3 py-3">
				<Skeleton className="h-4 w-4" />
				<Skeleton className="h-4 w-40" />
				<Skeleton className="h-4 w-20" />
				<Skeleton className="h-4 w-24" />
				<Skeleton className="h-4 w-24" />
			</div>
			{Array.from({ length: 5 }).map((_, row) => (
				<div
					key={row}
					className="flex items-center gap-3 border-t px-3 py-3"
				>
					<Skeleton className="h-4 w-4" />
					<Skeleton className="h-4 w-40" />
					<Skeleton className="h-4 w-20" />
					<Skeleton className="h-4 w-24" />
					<Skeleton className="h-4 w-24" />
				</div>
			))}
		</div>
	);
}

function IssuedTableSkeleton() {
	return (
		<Table className="[&_td]:px-4 [&_td]:py-3 [&_th]:px-4">
			<TableHeader className="bg-muted/50">
				<TableRow>
					<TableHead>Nome</TableHead>
					<TableHead>Tipo</TableHead>
					<TableHead>Carga</TableHead>
					<TableHead>Código</TableHead>
					<TableHead className="text-right">Ações</TableHead>
				</TableRow>
			</TableHeader>
			<TableBody>
				{Array.from({ length: 5 }).map((_, row) => (
					<TableRow key={row}>
						<TableCell>
							<Skeleton className="h-5 w-40" />
						</TableCell>
						<TableCell>
							<Skeleton className="h-5 w-24" />
						</TableCell>
						<TableCell>
							<Skeleton className="h-5 w-20" />
						</TableCell>
						<TableCell>
							<Skeleton className="h-5 w-28" />
						</TableCell>
						<TableCell>
							<Skeleton className="ml-auto h-8 w-56" />
						</TableCell>
					</TableRow>
				))}
			</TableBody>
		</Table>
	);
}

export default function CertificatesPage() {
	const { projectId, can } = useDashboard();
	const utils = trpc.useUtils();
	const router = useRouter();
	const [exporting, setExporting] = useState<"csv" | "zip" | null>(null);
	const [kind, setKind] = useState<"participant" | "monitor" | "speaker">(
		"participant",
	);
	const [scope, setScope] = useState<"event" | "activity">("event");
	const [activityId, setActivityId] = useState<string>("");
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [search, setSearch] = useState("");
	const [overrides, setOverrides] = useState<Record<string, RowOverride>>({});
	const [showOnlyOverflow, setShowOnlyOverflow] = useState(false);
	const [candidatePage, setCandidatePage] = useState(1);
	const [acknowledgeSupersede, setAcknowledgeSupersede] = useState(false);

	// Debounce da busca para não refiltrar a lista a cada tecla.
	const debouncedSearch = useDebounce(search, 300);
	// Sincroniza o reset da página na renderização (sem cascata de efeito).
	const [paginationKey, setPaginationKey] = useState({
		search: debouncedSearch,
		showOnlyOverflow,
	});
	if (
		paginationKey.search !== debouncedSearch ||
		paginationKey.showOnlyOverflow !== showOnlyOverflow
	) {
		setPaginationKey({ search: debouncedSearch, showOnlyOverflow });
		setCandidatePage(1);
	}
	const isSearching = search !== debouncedSearch;
	const reissueDialog = useDialogTarget<IssuedCertificate>();
	const revokeDialog = useDialogTarget<IssuedCertificate>();
	const breakdownDialog = useDialogTarget<CertificateBreakdownTarget>();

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
		if (exporting) return;
		setExporting("csv");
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
		} finally {
			setExporting(null);
		}
	}

	async function startZipExport() {
		if (exporting) return;
		setExporting("zip");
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
			setExporting(null);
		}
	}

	const candidates = useMemo(() => {
		const all = preview.data?.candidates ?? [];
		const query = debouncedSearch.trim().toLowerCase();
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
	}, [preview.data, debouncedSearch, showOnlyOverflow]);

	const candidatePageCount = Math.max(
		1,
		Math.ceil(candidates.length / CANDIDATES_PAGE_SIZE),
	);
	const currentCandidatePage = Math.min(candidatePage, candidatePageCount);
	const pagedRows = useMemo(() => {
		const start = (currentCandidatePage - 1) * CANDIDATES_PAGE_SIZE;
		return candidates.slice(start, start + CANDIDATES_PAGE_SIZE);
	}, [candidates, currentCandidatePage]);
	const showingStart =
		candidates.length > 0
			? (currentCandidatePage - 1) * CANDIDATES_PAGE_SIZE + 1
			: 0;
	const showingEnd = Math.min(
		currentCandidatePage * CANDIDATES_PAGE_SIZE,
		candidates.length,
	);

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

	function openCandidateBreakdown(
		candidate: CertificateCandidate,
		key: string,
		override: RowOverride,
		totalMinutes: number,
	) {
		breakdownDialog.openWith({
			id: key,
			holderName: override.holderName || candidate.holderName,
			context: candidate.activityTitle ?? "Certificado geral do evento",
			totalMinutes,
			adjustedMinutes: override.workloadMinutes,
			lines: buildWorkloadBreakdown({
				activities: candidate.activities,
				reception: candidate.reception,
				workloadMinutes: totalMinutes,
				overrides:
					override.workloadMinutes !== undefined
						? { workloadMinutes: override.workloadMinutes }
						: {},
			}),
			notCounted: candidate.notCountedActivities,
		});
	}

	function openIssuedBreakdown(certificate: IssuedCertificate) {
		breakdownDialog.openWith({
			id: certificate.id,
			holderName: certificate.snapshot.holderName,
			context:
				certificate.activity?.name ??
				(certificate.scope === "event"
					? "Certificado geral do evento"
					: "Atividade"),
			totalMinutes: certificate.snapshot.workloadMinutes,
			adjustedMinutes: certificate.snapshot.overrides?.workloadMinutes,
			lines: buildWorkloadBreakdown(certificate.snapshot),
		});
	}

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-end justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">Certificados</h1>
					<p className="text-muted-foreground text-sm">
						Confira a carga horária calculada, selecione as pessoas
						e emita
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
						disabled={exporting !== null}
						onClick={() => void downloadCsv()}
					>
						{exporting === "csv" ? (
							<Loader2 className="animate-spin" />
						) : (
							<Download />
						)}
						{exporting === "csv" ? "Exportando…" : "Exportar CSV"}
					</Button>
					<Button
						variant="outline"
						disabled={exporting !== null}
						onClick={() => void startZipExport()}
					>
						{exporting === "zip" ? (
							<Loader2 className="animate-spin" />
						) : (
							<FileArchive />
						)}
						{exporting === "zip" ? "Preparando…" : "Exportar ZIP"}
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
				<CardContent>
					<div className="grid gap-3 sm:grid-cols-3">
						<div className="flex flex-col gap-1.5 text-sm">
							<Label htmlFor="certificate-kind">Tipo</Label>
							<Select
								value={kind}
								onValueChange={(value) => {
									setKind(value as typeof kind);
									setSelected(new Set());
									setOverrides({});
									setCandidatePage(1);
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
									setCandidatePage(1);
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
								disabled={
									scope !== "activity" || activities.isPending
								}
								onValueChange={(value) => {
									setActivityId(
										value === "__none" ? "" : value,
									);
									setSelected(new Set());
									setOverrides({});
									setCandidatePage(1);
								}}
							>
								<SelectTrigger
									id="certificate-activity"
									className="w-full"
								>
									<SelectValue
										placeholder={
											activities.isPending
												? "Carregando…"
												: "Selecione…"
										}
									/>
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
					</div>
				</CardContent>
			</Card>

			<Tabs defaultValue="issue" className="gap-4">
				<TabsList>
					<TabsTrigger value="issue">Emissão</TabsTrigger>
					<TabsTrigger value="issued">
						Emitidos
						{issued.data ? (
							<span className="text-muted-foreground text-xs tabular-nums">
								({issued.data.length})
							</span>
						) : null}
						{issued.isFetching ? (
							<Loader2 className="animate-spin" />
						) : null}
					</TabsTrigger>
				</TabsList>

				<TabsContent value="issue">
					<Card>
						<CardContent className="flex flex-col gap-4">
							<div className="flex flex-wrap items-end gap-3">
								<div className="flex min-w-56 flex-1 flex-col gap-1.5 text-sm">
									<Label htmlFor="certificate-search">
										Buscar
									</Label>
									<Input
										id="certificate-search"
										value={search}
										onChange={(event) =>
											setSearch(event.target.value)
										}
										placeholder="Nome, atividade, função…"
									/>
								</div>
								<label className="flex items-center gap-2 pb-2 text-sm">
									<input
										type="checkbox"
										checked={showOnlyOverflow}
										onChange={(event) => {
											setShowOnlyOverflow(
												event.target.checked,
											);
											setCandidatePage(1);
										}}
									/>
									Somente com estouro de texto (
									{overflowCount})
								</label>
								{isSearching ||
								(preview.isFetching && !preview.isPending) ? (
									<span className="text-muted-foreground inline-flex items-center gap-1 pb-2 text-xs">
										<Loader2 className="size-3 animate-spin" />
										{isSearching
											? "Filtrando…"
											: "Atualizando…"}
									</span>
								) : null}
							</div>

							{scope === "activity" && !activityId ? (
								<p className="text-muted-foreground text-sm">
									Selecione uma atividade para ver os
									elegíveis.
								</p>
							) : preview.isPending ? (
								<div className="flex flex-col gap-2">
									<div className="text-muted-foreground flex items-center gap-2 text-sm">
										<Loader2 className="size-4 animate-spin" />
										Calculando cargas horárias…
									</div>
									<PreviewTableSkeleton />
								</div>
							) : preview.isError ? (
								<div className="text-destructive flex flex-col gap-2 text-sm">
									<p>
										Não foi possível carregar a prévia.
										Verifique se o modelo está pronto (bloco
										de verificação).
									</p>
									<Button
										variant="outline"
										size="sm"
										className="self-start"
										onClick={() => void preview.refetch()}
									>
										Tentar novamente
									</Button>
								</div>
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
											Selecionar elegíveis (
											{eligible.length})
										</Button>
										<Button
											variant="outline"
											size="sm"
											onClick={() =>
												setSelected(new Set())
											}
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
											{issue.isPending ? (
												<Loader2 className="animate-spin" />
											) : null}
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
												{supersedeCount} certificado(s)
												por atividade serão
												substituídos. Eles deixam de ser
												válidos e passam a apontar para
												o novo certificado.
											</span>
										</label>
									) : null}

									<div className="overflow-x-auto">
										<table className="w-full text-sm">
											<thead className="bg-muted/50 text-left">
												<tr>
													<th className="w-10 p-3" />
													<th className="p-3">
														Nome
													</th>
													<th className="p-3">
														Carga
													</th>
													<th className="p-3">
														Função
													</th>
													<th className="p-3">
														Situação
													</th>
												</tr>
											</thead>
											<tbody>
												{pagedRows.map((candidate) => {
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
																			event
																				.target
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
																		Corrigir
																		nesta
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
																		{!preview
																			.data
																			?.project
																			.isArchived &&
																		can(
																			"participants.manage",
																		) ? (
																			<button
																				type="button"
																				className="text-primary cursor-pointer text-left text-xs underline"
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
																				nome
																				por
																				evento
																			</button>
																		) : null}
																	</div>
																</details>
															</td>
															<td className="p-3">
																<div className="flex items-center justify-between gap-3">
																	<div className="min-w-0">
																		<p className="whitespace-nowrap">
																			{formatWorkloadMinutes(
																				effectiveTotal,
																			)}
																		</p>
																		<p className="text-muted-foreground text-xs">
																			{
																				candidate
																					.activities
																					.length
																			}{" "}
																			ativ.
																		</p>
																	</div>
																	{candidate
																		.activities
																		.length >
																		0 ||
																	candidate
																		.reception
																		.length >
																		0 ? (
																		<Button
																			type="button"
																			variant="ghost"
																			size="icon-sm"
																			aria-label="Como foi calculada"
																			title="Como foi calculada"
																			onClick={() =>
																				openCandidateBreakdown(
																					candidate,
																					key,
																					override,
																					effectiveTotal,
																				)
																			}
																		>
																			<Calculator />
																		</Button>
																	) : null}
																</div>
																{scope ===
																	"event" &&
																candidate
																	.overlap
																	.activityCertificateIds
																	.length >
																	0 ? (
																	<p className="mt-1 text-xs text-amber-600">
																		{
																			candidate
																				.overlap
																				.activityCertificateIds
																				.length
																		}{" "}
																		certificado(s)
																		por
																		atividade
																		já
																		emitido(s).
																	</p>
																) : null}
																{scope ===
																	"activity" &&
																candidate
																	.overlap
																	.hasEventCertificate ? (
																	<p className="text-muted-foreground mt-1 text-xs">
																		Carga já
																		incluída
																		no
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
															Nenhuma pessoa
															elegível com os
															filtros atuais.
														</td>
													</tr>
												) : null}
											</tbody>
										</table>
									</div>
									{candidates.length > 0 ? (
										<div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
											<p className="text-muted-foreground text-sm">
												Mostrando {showingStart}–
												{showingEnd} de{" "}
												{candidates.length} resultado
												{candidates.length === 1
													? ""
													: "s"}
											</p>
											<CandidatesPagination
												currentPage={
													currentCandidatePage
												}
												totalPages={candidatePageCount}
												onPageChange={setCandidatePage}
											/>
										</div>
									) : null}
								</>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="issued">
					<Card className="overflow-hidden py-0">
						<CardContent className="p-0">
							{issued.isPending ? (
								<IssuedTableSkeleton />
							) : issued.isError ? (
								<div className="text-destructive flex flex-col gap-2 p-6 text-sm">
									<p>
										Não foi possível carregar os
										certificados emitidos.
									</p>
									<Button
										variant="outline"
										size="sm"
										className="self-start"
										onClick={() => void issued.refetch()}
									>
										Tentar novamente
									</Button>
								</div>
							) : (
								<Table className="[&_td]:px-4 [&_td]:py-3 [&_th]:px-4">
									<TableHeader className="bg-muted/50">
										<TableRow>
											<TableHead>Nome</TableHead>
											<TableHead>Tipo</TableHead>
											<TableHead>Carga</TableHead>
											<TableHead>Código</TableHead>
											<TableHead className="text-right">
												Ações
											</TableHead>
										</TableRow>
									</TableHeader>
									<TableBody>
										{(issued.data ?? []).map(
											(certificate) => (
												<TableRow key={certificate.id}>
													<TableCell className="font-medium">
														{
															certificate.snapshot
																.holderName
														}
													</TableCell>
													<TableCell>
														{certificate.kind}
														{certificate.activity
															? ` · ${certificate.activity.name}`
															: ""}
													</TableCell>
													<TableCell>
														<div className="flex items-center justify-between gap-3">
															<span className="whitespace-nowrap">
																{formatWorkloadMinutes(
																	certificate
																		.snapshot
																		.workloadMinutes,
																)}
															</span>
															<Button
																type="button"
																variant="ghost"
																size="icon-sm"
																aria-label="Como foi calculada"
																title="Como foi calculada"
																onClick={() =>
																	openIssuedBreakdown(
																		certificate,
																	)
																}
															>
																<Calculator />
															</Button>
														</div>
													</TableCell>
													<TableCell className="font-mono text-xs">
														{certificate.code}
													</TableCell>
													<TableCell className="text-right">
														<div className="flex flex-wrap items-center justify-end gap-2">
															<Button
																asChild
																variant="outline"
																size="sm"
															>
																<a
																	href={`/api/certificates/${certificate.id}/pdf`}
																>
																	<Download />
																	Baixar
																</a>
															</Button>
															<Button
																variant="outline"
																size="sm"
																onClick={() =>
																	reissueDialog.openWith(
																		certificate,
																	)
																}
															>
																<RotateCw />
																Reemitir
															</Button>
															<Button
																variant="destructive"
																size="sm"
																onClick={() =>
																	revokeDialog.openWith(
																		certificate,
																	)
																}
															>
																<Ban />
																Revogar
															</Button>
														</div>
													</TableCell>
												</TableRow>
											),
										)}
										{issued.data &&
										issued.data.length === 0 ? (
											<TableRow>
												<TableCell
													colSpan={5}
													className="text-muted-foreground py-8 text-center"
												>
													Nenhum certificado emitido
													com os filtros atuais.
												</TableCell>
											</TableRow>
										) : null}
									</TableBody>
								</Table>
							)}
						</CardContent>
					</Card>
				</TabsContent>
			</Tabs>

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
			<CertificateBreakdownDialog
				open={breakdownDialog.open}
				onOpenChange={breakdownDialog.onOpenChange}
				target={breakdownDialog.target}
			/>
		</div>
	);
}
