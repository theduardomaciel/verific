"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import { keepPreviousData } from "@tanstack/react-query";
import {
	Ban,
	Calculator,
	Download,
	EllipsisIcon,
	FileArchive,
	LayoutTemplate,
	Loader2,
	Mail,
	RotateCw,
	Signature,
	TriangleAlert,
} from "lucide-react";
import { toast } from "sonner";

import type { RouterInputs, RouterOutput } from "@verific/api";
import { buildWorkloadBreakdown } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";
import { allowsPerActivityParticipant } from "@verific/drizzle/certificate-settings";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Combobox } from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelWithTip } from "@/components/ui/label-with-tip";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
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
import { IssueCertificatesDialog } from "@/components/certificates/issue-certificates-dialog";
import {
	NotifyCertificateDialog,
	type NotifyCertificateTarget,
} from "@/components/certificates/notify-certificate-dialog";
import { NotifyIssuedCard } from "@/components/certificates/notify-issued-card";
import { ReissueCertificateDialog } from "@/components/certificates/reissue-certificate-dialog";
import { RevokeCertificateDialog } from "@/components/certificates/revoke-certificate-dialog";
import { SendInvitationsCard } from "@/components/certificates/send-invitations-card";
import { useDashboard } from "@/components/dashboard/dashboard-context";
import { TablePagination } from "@/components/dashboard/pagination";

import { useDebounce } from "@/hooks/use-debounce";
import { useDialogTarget } from "@/hooks/use-dialog-target";
import { pluralize } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/react";

import { CertificateRequestsList } from "./requests";

const CANDIDATES_PAGE_SIZE = 10;
const ISSUED_PAGE_SIZE = 10;

const KIND_LABELS = {
	participant: "Participante",
	monitor: "Monitor",
	speaker: "Palestrante",
} as const;

const SCOPE_LABELS = {
	event: "Total do evento",
	activity: "Por atividade",
	reception: "Participação no evento",
} as const;

/** O documento de cada escopo, na frase da confirmação da emissão. */
const SCOPE_DOCUMENT_LABELS = {
	event: "o certificado do total do evento",
	activity: "o certificado de cada atividade",
	reception: "o certificado de participação no evento",
} as const;

/** O que cada escopo cobre; vai no tooltip do rótulo "Escopo". */
const SCOPE_DESCRIPTIONS = {
	event: "Um documento por pessoa, com as atividades assistidas e as horas de participação no evento. Emitir o total é definitivo e impede a pessoa de receber depois os documentos por atividade e o de participação; quem já tem um desses não pode mais emitir o total.",
	activity:
		"Um documento por atividade, com a carga dela. Só entram as atividades liberadas em Configurações → Certificados (e, em monitoria/palestra, quem tem o vínculo).",
	reception:
		"Só as horas de presença no evento (credenciamento), sem as atividades. É uma parte do total e não deve ser somada a ele.",
} as const;

type CandidateSort = NonNullable<
	RouterInputs["getCertificateIssuancePreview"]["sort"]
>;

/** Situação filtrável de uma linha: o mesmo estado que a coluna exibe. */
type CandidateEligibility = NonNullable<
	RouterInputs["getCertificateIssuancePreview"]["eligibility"]
>;

const CANDIDATE_SORT_LABELS: Record<CandidateSort, string> = {
	name_asc: "Nome (A–Z)",
	workload_desc: "Carga horária (maior primeiro)",
	workload_asc: "Carga horária (menor primeiro)",
};

const CANDIDATE_ELIGIBILITY_LABELS: Record<CandidateEligibility, string> = {
	all: "Todas as situações",
	eligible: "Elegível",
	no_workload: "Sem carga horária",
	below_minimum: "Abaixo da carga mínima",
	already_issued: "Já possui o certificado",
	overlap_blocked: "Bloqueado por sobreposição",
};

/**
 * Estado do aviso "certificados disponíveis" na tabela de emitidos.
 *
 * A ausência de linha na fila é exatamente o caso que a organização resolve
 * aqui: emitir sem avisar deixou o certificado pronto e o e-mail pendente.
 */
const NOTIFY_STATUS_LABELS: Record<string, string> = {
	pending: "Na fila",
	sending: "Enviando",
	sent: "Avisado",
	failed: "Falhou",
	blocked_quota: "Sem cota",
	skipped: "Não enviado",
};

function NotifyBadge({
	state,
}: {
	state?: { status: string; sentAt: string | null };
}) {
	if (!state) {
		return (
			<span className="text-muted-foreground text-xs">Não avisado</span>
		);
	}
	const sent = state.status === "sent";
	return (
		<span
			className={
				sent
					? "text-xs text-emerald-600 dark:text-emerald-400"
					: "text-muted-foreground text-xs"
			}
			title={
				state.sentAt
					? `Enviado em ${new Date(state.sentAt).toLocaleString("pt-BR")}`
					: undefined
			}
		>
			{NOTIFY_STATUS_LABELS[state.status] ?? state.status}
		</span>
	);
}

function countLabel(count: number, singular: string, plural: string) {
	return `${count} ${pluralize(count, singular, plural)}`;
}

interface RowOverride {
	holderName?: string;
	workloadMinutes?: number;
	roleLabel?: string;
	activityTitle?: string;
}

type IssuedCertificate = NonNullable<
	RouterOutput["listCertificates"]
>["certificates"][number];
type CertificateCandidate = NonNullable<
	RouterOutput["getCertificateIssuancePreview"]
>["candidates"][number];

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
	const [scope, setScope] = useState<"event" | "activity" | "reception">(
		"event",
	);
	const [activityId, setActivityId] = useState<string>("");
	const [selected, setSelected] = useState<Set<string>>(new Set());
	const [search, setSearch] = useState("");
	const [overrides, setOverrides] = useState<Record<string, RowOverride>>({});
	const [candidateSort, setCandidateSort] =
		useState<CandidateSort>("name_asc");
	const [candidateEligibility, setCandidateEligibility] =
		useState<CandidateEligibility>("all");
	const [candidatePage, setCandidatePage] = useState(1);
	const [issuedPage, setIssuedPage] = useState(1);
	const [selectingAll, setSelectingAll] = useState(false);
	const [acknowledgeClosure, setAcknowledgeClosure] = useState(false);
	// O aviso por e-mail sai junto da emissão, a não ser que a organização
	// queira conferir o PDF antes; nesse caso ele fica pendente na aba
	// Notificações. A escolha é da confirmação da emissão.
	const [notifyOnIssue, setNotifyOnIssue] = useState(true);
	const [issueDialogOpen, setIssueDialogOpen] = useState(false);
	// `null` até a primeira interação: a aba inicial depende do modo, que
	// chega depois da configuração (`on_demand` abre no convite).
	const [tab, setTab] = useState<string | null>(null);
	// Só a contagem: a lista completa tem query própria, dentro da aba.
	const openRequests = trpc.listCertificateRequests.useQuery(
		{ projectId, status: "open", page: 1, pageSize: 1 },
		{ refetchOnWindowFocus: false },
	);

	// Busca com debounce: a query só muda depois que a digitação para.
	const debouncedSearch = useDebounce(search, 350);
	// Reset da página na renderização evita pedir uma página fora do intervalo.
	const [paginationKey, setPaginationKey] = useState({
		search: debouncedSearch,
		sort: candidateSort,
		eligibility: candidateEligibility,
	});
	if (
		paginationKey.search !== debouncedSearch ||
		paginationKey.sort !== candidateSort ||
		paginationKey.eligibility !== candidateEligibility
	) {
		setPaginationKey({
			search: debouncedSearch,
			sort: candidateSort,
			eligibility: candidateEligibility,
		});
		setCandidatePage(1);
	}
	const isSearching = search !== debouncedSearch;

	const reissueDialog = useDialogTarget<IssuedCertificate>();
	const revokeDialog = useDialogTarget<IssuedCertificate>();
	const breakdownDialog = useDialogTarget<CertificateBreakdownTarget>();
	const notifyDialog = useDialogTarget<NotifyCertificateTarget>();

	const activities = trpc.listCertificateActivities.useQuery({ projectId });
	const settings = trpc.getCertificateSettings.useQuery({ projectId });
	// Emissão sob demanda: a organização não emite, ela convida. Enquanto a
	// configuração carrega, o fluxo de emissão continua sendo o padrão.
	const onDemand = settings.data?.settings.issuance.mode === "on_demand";
	// Só o padrão depende do modo: em `on_demand` a página abre no convite.
	const activeTab = tab ?? (onDemand ? "notifications" : "issue");
	const preview = trpc.getCertificateIssuancePreview.useQuery(
		{
			projectId,
			kind,
			scope,
			activityId: scope === "activity" ? activityId : null,
			query: debouncedSearch || undefined,
			page: candidatePage,
			pageSize: CANDIDATES_PAGE_SIZE,
			sort: candidateSort,
			eligibility: candidateEligibility,
		},
		{
			// `on_demand` também emite daqui: a organização escolhe pessoas e
			// documentos mesmo quando o titular pode emitir sozinho.
			enabled: scope !== "activity" || Boolean(activityId),
			refetchOnWindowFocus: false,
			placeholderData: keepPreviousData,
			// Trocar de aba/voltar não remonta o cálculo caro da prévia.
			staleTime: 30 * 1000,
		},
	);
	const issued = trpc.listCertificates.useQuery(
		{
			projectId,
			kind,
			scope,
			activityId:
				scope === "activity" ? activityId || undefined : undefined,
			page: issuedPage,
			pageSize: ISSUED_PAGE_SIZE,
		},
		{
			refetchOnWindowFocus: false,
			placeholderData: keepPreviousData,
			staleTime: 30 * 1000,
		},
	);

	// Filtro sem paginação e sem busca: é o recorte que a rodada de avisos
	// alcança. A busca é da tabela de emitidos, não da rodada — quem avisa em
	// lote espera alcançar o documento inteiro, não o que está na tela.
	const notifyFilter = {
		kind,
		scope,
		activityId: scope === "activity" ? activityId || undefined : undefined,
	};
	/** Estado do aviso de um certificado emitido (por pessoa + lote). */
	const notifiedFor = (userId: string, issuanceBatchId: string) =>
		issued.data?.notified[`${userId}:${issuanceBatchId}`];

	const issue = trpc.issueCertificates.useMutation({
		onSuccess: async (result) => {
			setIssueDialogOpen(false);
			setSelected(new Set());
			setOverrides({});
			setAcknowledgeClosure(false);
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

	/**
	 * Aviso de certificados disponíveis, por linha da tabela.
	 *
	 * `resend` acompanha o estado: quem ainda não foi avisado recebe o primeiro
	 * e-mail (a rodada é idempotente), quem já recebeu ganha um reenvio com
	 * chave nova.
	 */
	const notifyIssued = trpc.notifyIssuedCertificates.useMutation({
		onSuccess: async (result) => {
			notifyDialog.close();
			await Promise.all([
				utils.listCertificates.invalidate(),
				utils.countPendingCertificateNotifications.invalidate(),
			]);
			const withoutEmail =
				result.withoutEmail > 0
					? ` ${result.withoutEmail} sem e-mail cadastrado.`
					: "";
			toast.success(
				result.notified > 0
					? `Aviso enviado para ${result.notified} ${pluralize(result.notified, "pessoa", "pessoas")}.${withoutEmail}`
					: `Nenhum aviso enviado.${withoutEmail}`,
			);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível avisar.");
		},
	});

	const revoke = trpc.revokeCertificate.useMutation({
		onSuccess: async () => {
			// Revogar devolve a pessoa à lista de elegíveis e muda a
			// sobreposição, então a prévia também precisa ser recalculada.
			await Promise.all([
				utils.listCertificates.invalidate(),
				utils.getCertificateIssuancePreview.invalidate(),
			]);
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

	const candidates = preview.data?.candidates ?? [];
	const totalCandidates = preview.data?.total ?? 0;
	const candidatePageCount = preview.data?.pageCount ?? 1;
	const currentCandidatePage = preview.data?.page ?? candidatePage;
	const showingStart =
		totalCandidates > 0
			? (currentCandidatePage - 1) * CANDIDATES_PAGE_SIZE + 1
			: 0;
	const showingEnd = Math.min(
		currentCandidatePage * CANDIDATES_PAGE_SIZE,
		totalCandidates,
	);

	const issuedTotal = issued.data?.total ?? 0;
	const issuedCurrentPage = issued.data?.page ?? issuedPage;
	const issuedShowingStart =
		issuedTotal > 0 ? (issuedCurrentPage - 1) * ISSUED_PAGE_SIZE + 1 : 0;
	const issuedShowingEnd = Math.min(
		issuedCurrentPage * ISSUED_PAGE_SIZE,
		issuedTotal,
	);

	const eligible = useMemo(
		() => candidates.filter((candidate) => candidate.eligible),
		[candidates],
	);
	const selectedEligible = selected.size;
	const overlapPolicy = settings.data?.settings.overlapPolicy ?? "block";
	// Escopo que o titular não vê: com `on_demand` só a organização emite
	// daqui, e a tabela avisa isso em vez de deixar a dúvida.
	const scopeHiddenFromHolder =
		onDemand && settings.data
			? !settings.data.settings.holderScopes[scope]
			: false;
	// Emitir o total fecha as outras opções para quem recebe: a organização
	// confirma que sabe disso na confirmação da emissão.
	const requiresClosureAcknowledgement =
		overlapPolicy === "block" && scope === "event";
	const canIssue = selectedEligible > 0 && !issue.isPending;

	const keyFor = (userId: string, activityId: string | null) =>
		`${userId}::${activityId ?? "event"}`;

	/**
	 * Emissão a partir da seleção da tabela.
	 *
	 * `notify` vem da confirmação: emitir sem avisar deixa o envio pendente na
	 * aba Notificações, para quem quiser conferir o PDF antes.
	 */
	const submitIssue = () => {
		const rowActivityId = scope === "activity" ? activityId : null;
		issue.mutate({
			projectId,
			kind,
			scope,
			activityId: rowActivityId,
			notify: notifyOnIssue,
			rows: [...selected].map((userId) => {
				const override = overrides[keyFor(userId, rowActivityId)];
				return {
					userId,
					...(override?.holderName
						? { holderName: override.holderName }
						: {}),
					...(override?.workloadMinutes !== undefined
						? { workloadMinutes: override.workloadMinutes }
						: {}),
					...(override?.roleLabel
						? { roleLabel: override.roleLabel }
						: {}),
					...(override?.activityTitle
						? { activityTitle: override.activityTitle }
						: {}),
				};
			}),
		});
	};

	// Lista vazia = todas as atividades (ver `allowsPerActivityParticipant`).
	const allowsActivity = (activityId: string) =>
		settings.data
			? allowsPerActivityParticipant(settings.data.settings, activityId)
			: true;

	// Função é um enum de frases configurado por evento: participante/monitor
	// têm rótulo fixo; palestrantes usam o mapa por categoria de atividade.
	// Mantemos também o valor do snapshot para certificados antigos/custom.
	const reissueRoleOptions = useMemo(() => {
		const target = reissueDialog.target;
		const roleMap = settings.data?.settings.roleMap;
		const base =
			target?.kind === "participant"
				? ["participante"]
				: target?.kind === "monitor"
					? ["monitor"]
					: roleMap
						? Object.values(roleMap).map((entry) => entry.role)
						: [];
		const unique = new Set(base);
		if (target?.snapshot.roleLabel) {
			unique.add(target.snapshot.roleLabel);
		}
		return [...unique].sort((a, b) => a.localeCompare(b, "pt-BR"));
	}, [reissueDialog.target, settings.data?.settings.roleMap]);

	function setCandidateSelected(userId: string, checked: boolean) {
		setSelected((current) => {
			const next = new Set(current);
			if (checked) next.add(userId);
			else next.delete(userId);
			return next;
		});
	}

	function selectPageEligible() {
		setSelected((current) => {
			const next = new Set(current);
			for (const candidate of eligible) next.add(candidate.userId);
			return next;
		});
	}

	function clearSelection() {
		setSelected(new Set());
	}

	async function selectAllEligible() {
		if (selectingAll || !preview.data?.eligibleTotal) return;

		setSelectingAll(true);
		try {
			const userIds = await utils.listCertificateEligibleUsers.fetch({
				projectId,
				kind,
				scope,
				activityId: scope === "activity" ? activityId : null,
				query: debouncedSearch || undefined,
			});
			setSelected(new Set(userIds));
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Não foi possível selecionar os elegíveis.",
			);
		} finally {
			setSelectingAll(false);
		}
	}

	function openCandidateBreakdown(
		candidate: CertificateCandidate,
		key: string,
		override: RowOverride,
		totalMinutes: number,
	) {
		breakdownDialog.openWith({
			id: key,
			holderName: override.holderName || candidate.holderName,
			context: candidate.activityTitle ?? "Total do evento",
			totalMinutes,
			adjustedMinutes: override.workloadMinutes,
			lines: buildWorkloadBreakdown({
				activities: candidate.activities,
				reception: candidate.reception,
				workloadMinutes: totalMinutes,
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
					? "Total do evento"
					: "Atividade"),
			totalMinutes: certificate.snapshot.workloadMinutes,
			adjustedMinutes: certificate.snapshot.overrides?.workloadMinutes,
			lines: buildWorkloadBreakdown(certificate.snapshot),
		});
	}

	// Filtros que dizem *o que* está sendo emitido ou listado. Ficam dentro
	// das abas que os consomem: em Convite e Solicitações eles não filtram
	// nada, e um seletor que não filtra é pior que nenhum.
	const issuanceCard = (
		<Card>
			<CardContent className="flex flex-col gap-3">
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
								setIssuedPage(1);
								setAcknowledgeClosure(false);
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
										<SelectItem key={value} value={value}>
											{label}
										</SelectItem>
									),
								)}
							</SelectContent>
						</Select>
					</div>
					<div className="flex flex-col gap-1.5 text-sm">
						<LabelWithTip
							htmlFor="certificate-scope"
							tip={SCOPE_DESCRIPTIONS[scope]}
							tipLabel="O que este escopo cobre"
						>
							Escopo
						</LabelWithTip>
						<Select
							value={scope}
							onValueChange={(value) => {
								setScope(value as typeof scope);
								setSelected(new Set());
								setOverrides({});
								setCandidatePage(1);
								setIssuedPage(1);
								setAcknowledgeClosure(false);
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
										<SelectItem key={value} value={value}>
											{label}
										</SelectItem>
									),
								)}
							</SelectContent>
						</Select>
					</div>
					<div className="flex flex-col gap-1.5 text-sm">
						<Label htmlFor="certificate-activity">Atividade</Label>
						<Combobox
							id="certificate-activity"
							value={activityId}
							disabled={
								scope !== "activity" || activities.isPending
							}
							placeholder={
								activities.isPending
									? "Carregando…"
									: "Selecione…"
							}
							searchMessage="Pesquisar atividade..."
							emptyMessage="Nenhuma atividade encontrada."
							items={[
								{ label: "Selecione…", value: "" },
								...(activities.data ?? []).map((activity) => ({
									label: `${activity.name}${
										kind === "participant" &&
										!allowsActivity(activity.id)
											? " (não habilitada)"
											: ""
									}`,
									value: activity.id,
								})),
							]}
							onChange={(value) => {
								setActivityId(value ?? "");
								setSelected(new Set());
								setOverrides({});
								setCandidatePage(1);
								setIssuedPage(1);
							}}
						/>
					</div>
				</div>
				{scopeHiddenFromHolder ? (
					<p className="text-muted-foreground flex items-start gap-1.5 text-xs">
						<TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
						Este escopo não aparece para o titular e só pode ser
						emitido aqui, pela organização.
					</p>
				) : null}
			</CardContent>
		</Card>
	);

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
							<Signature />
							Assinaturas
						</Link>
					</Button>
					<Button asChild variant="outline">
						<Link
							href={`/dashboard/certificates/templates/${kind}`}
						>
							<LayoutTemplate />
							Editar modelo
						</Link>
					</Button>
					<Popover>
						<PopoverTrigger asChild>
							<Button
								size="icon"
								variant="outline"
								aria-label="Exportar certificados"
							>
								<EllipsisIcon />
							</Button>
						</PopoverTrigger>
						<PopoverContent align="end" className="w-fit p-1!">
							<div className="grid gap-1">
								<Button
									className="justify-start gap-3"
									size="sm"
									variant="ghost"
									disabled={exporting !== null}
									onClick={() => void downloadCsv()}
								>
									{exporting === "csv" ? (
										<Loader2 className="animate-spin" />
									) : (
										<Download />
									)}
									{exporting === "csv"
										? "Exportando…"
										: "Exportar CSV"}
								</Button>
								<Button
									className="justify-start gap-3"
									size="sm"
									variant="ghost"
									disabled={exporting !== null}
									onClick={() => void startZipExport()}
								>
									{exporting === "zip" ? (
										<Loader2 className="animate-spin" />
									) : (
										<FileArchive />
									)}
									{exporting === "zip"
										? "Preparando…"
										: "Exportar ZIP"}
								</Button>
							</div>
						</PopoverContent>
					</Popover>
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

			{overlapPolicy === "allow" ? (
				<Alert className="border-warning/30 bg-warning/5 [&>svg]:text-warning">
					<TriangleAlert />
					<AlertTitle>Sobreposição liberada neste evento</AlertTitle>
					<AlertDescription>
						O total do evento e as partes podem coexistir. A mesma
						pessoa consegue baixar os dois documentos e somar as
						cargas por conta própria. Somente mantenha assim se a
						instituição aceita documentos sobrepostos.
					</AlertDescription>
				</Alert>
			) : null}

			<Tabs value={activeTab} onValueChange={setTab} className="gap-4">
				<TabsList>
					<TabsTrigger value="issue">Emissão</TabsTrigger>
					<TabsTrigger value="issued">
						Emitidos
						{issued.data ? (
							<span className="text-muted-foreground text-xs tabular-nums">
								({issued.data.total})
							</span>
						) : null}
						{issued.isFetching ? (
							<Loader2 className="animate-spin" />
						) : null}
					</TabsTrigger>
					<TabsTrigger value="notifications">
						Notificações
					</TabsTrigger>
					<TabsTrigger value="requests">
						Solicitações
						{openRequests.data && openRequests.data.total > 0 ? (
							<span className="text-muted-foreground text-xs tabular-nums">
								({openRequests.data.total})
							</span>
						) : null}
					</TabsTrigger>
				</TabsList>

				<TabsContent value="issue" className="flex flex-col gap-4">
					{issuanceCard}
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
								<div className="flex w-full flex-col gap-1.5 text-sm sm:w-64">
									<Label htmlFor="certificate-sort">
										Ordenar por
									</Label>
									<Select
										value={candidateSort}
										onValueChange={(value) =>
											setCandidateSort(
												value as CandidateSort,
											)
										}
									>
										<SelectTrigger
											id="certificate-sort"
											className="w-full"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{Object.entries(
												CANDIDATE_SORT_LABELS,
											).map(([value, label]) => (
												<SelectItem
													key={value}
													value={value}
												>
													{label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
								<div className="flex w-full flex-col gap-1.5 text-sm sm:w-64">
									<Label htmlFor="certificate-eligibility">
										Situação
									</Label>
									<Select
										value={candidateEligibility}
										onValueChange={(value) =>
											setCandidateEligibility(
												value as CandidateEligibility,
											)
										}
									>
										<SelectTrigger
											id="certificate-eligibility"
											className="w-full"
										>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											{Object.entries(
												CANDIDATE_ELIGIBILITY_LABELS,
											).map(([value, label]) => (
												<SelectItem
													key={value}
													value={value}
												>
													{label}
												</SelectItem>
											))}
										</SelectContent>
									</Select>
								</div>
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
											onClick={selectPageEligible}
										>
											Selecionar página ({eligible.length}
											)
										</Button>
										<Button
											variant="outline"
											size="sm"
											disabled={
												selectingAll ||
												!preview.data?.eligibleTotal
											}
											onClick={() =>
												void selectAllEligible()
											}
										>
											{selectingAll ? (
												<Loader2 className="animate-spin" />
											) : null}
											Selecionar todos (
											{preview.data?.eligibleTotal ?? 0})
										</Button>
										<Button
											variant="outline"
											size="sm"
											onClick={clearSelection}
										>
											Limpar
										</Button>
										<Button
											disabled={!canIssue}
											onClick={() =>
												setIssueDialogOpen(true)
											}
										>
											{issue.isPending ? (
												<Loader2 className="animate-spin" />
											) : null}
											{issue.isPending
												? "Emitindo…"
												: `Emitir ${selectedEligible}`}
										</Button>
										{isSearching ||
										(preview.isFetching &&
											!preview.isPending) ? (
											<span className="text-muted-foreground ml-auto inline-flex items-center gap-1 text-xs">
												<Loader2 className="size-3 animate-spin" />
												{isSearching
													? "Filtrando…"
													: "Atualizando…"}
											</span>
										) : null}
									</div>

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
																	) =>
																		setCandidateSelected(
																			candidate.userId,
																			event
																				.target
																				.checked,
																		)
																	}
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
																		{candidate
																			.activities
																			.length >
																			0 ||
																		candidate
																			.reception
																			.length >
																			0 ? (
																			<p className="text-muted-foreground text-xs">
																				{[
																					candidate
																						.activities
																						.length >
																					0
																						? countLabel(
																								candidate
																									.activities
																									.length,
																								"atividade",
																								"atividades",
																							)
																						: null,
																					candidate
																						.reception
																						.length >
																					0
																						? countLabel(
																								candidate
																									.reception
																									.length,
																								"crédito de participação",
																								"créditos de participação",
																							)
																						: null,
																				]
																					.filter(
																						Boolean,
																					)
																					.join(
																						", ",
																					)}
																			</p>
																		) : null}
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
																	"activity" &&
																candidate
																	.overlap
																	.hasEventCertificate ? (
																	<p className="text-muted-foreground mt-1 text-xs">
																		Carga já
																		incluída
																		no total
																		do
																		evento
																	</p>
																) : null}
															</td>
															<td className="p-3">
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
												{totalCandidates === 0 ? (
													<tr>
														<td
															colSpan={5}
															className="text-muted-foreground p-4 text-center"
														>
															Nenhuma pessoa com
															os filtros atuais.
														</td>
													</tr>
												) : null}
											</tbody>
										</table>
									</div>
									{totalCandidates > 0 ? (
										<div className="flex flex-col items-center justify-between gap-3 sm:flex-row">
											<p className="text-muted-foreground text-sm">
												Mostrando {showingStart}–
												{showingEnd} de{" "}
												{totalCandidates} resultado
												{totalCandidates === 1
													? ""
													: "s"}
											</p>
											<TablePagination
												currentPage={
													currentCandidatePage
												}
												totalPages={candidatePageCount}
												onPageChange={setCandidatePage}
												disabled={preview.isFetching}
											/>
										</div>
									) : null}
								</>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent value="issued" className="flex flex-col gap-4">
					{issuanceCard}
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
								<>
									<Table className="[&_td]:px-4 [&_td]:py-3 [&_th]:px-4">
										<TableHeader className="bg-muted/50">
											<TableRow>
												<TableHead>Nome</TableHead>
												<TableHead>Tipo</TableHead>
												<TableHead>Carga</TableHead>
												<TableHead>Código</TableHead>
												<TableHead>Aviso</TableHead>
												<TableHead className="text-right">
													Ações
												</TableHead>
											</TableRow>
										</TableHeader>
										<TableBody>
											{(
												issued.data?.certificates ?? []
											).map((certificate) => (
												<TableRow key={certificate.id}>
													<TableCell className="max-w-56 font-medium">
														<span
															className="line-clamp-3 max-w-56 break-words whitespace-normal"
															title={
																certificate
																	.snapshot
																	.holderName
															}
														>
															{
																certificate
																	.snapshot
																	.holderName
															}
														</span>
														{certificate.origin ===
														"self" ? (
															<span className="text-muted-foreground block text-xs font-normal">
																emitido pelo
																titular
															</span>
														) : null}
													</TableCell>
													<TableCell className="max-w-64">
														<span
															className="line-clamp-3 max-w-64 break-words whitespace-normal"
															title={`${certificate.kind}${
																certificate.activity
																	? ` · ${certificate.activity.name}`
																	: ""
															}`}
														>
															{certificate.kind}
															{certificate.activity
																? ` · ${certificate.activity.name}`
																: ""}
														</span>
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
													<TableCell>
														<NotifyBadge
															state={notifiedFor(
																certificate.userId,
																certificate.issuanceBatchId,
															)}
														/>
													</TableCell>
													<TableCell className="text-right">
														<div className="flex flex-wrap items-center justify-end gap-2">
															<Button
																variant="outline"
																size="sm"
																onClick={() =>
																	notifyDialog.openWith(
																		{
																			userId: certificate.userId,
																			issuanceBatchId:
																				certificate.issuanceBatchId,
																			holderName:
																				certificate
																					.snapshot
																					.holderName,
																			notified:
																				Boolean(
																					notifiedFor(
																						certificate.userId,
																						certificate.issuanceBatchId,
																					),
																				),
																		},
																	)
																}
															>
																<Mail />
																{notifiedFor(
																	certificate.userId,
																	certificate.issuanceBatchId,
																)
																	? "Avisar de novo"
																	: "Avisar"}
															</Button>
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
											))}
											{issued.data &&
											issuedTotal === 0 ? (
												<TableRow>
													<TableCell
														colSpan={6}
														className="text-muted-foreground py-8 text-center"
													>
														Nenhum certificado
														emitido com os filtros
														atuais.
													</TableCell>
												</TableRow>
											) : null}
										</TableBody>
									</Table>
									{issued.data && issuedTotal > 0 ? (
										<div className="flex flex-col items-center justify-between gap-3 border-t px-4 py-3 sm:flex-row">
											<p className="text-muted-foreground text-sm">
												Mostrando {issuedShowingStart}–
												{issuedShowingEnd} de{" "}
												{issuedTotal} certificado
												{issuedTotal === 1 ? "" : "s"}
											</p>
											<TablePagination
												currentPage={issuedCurrentPage}
												totalPages={
													issued.data.pageCount
												}
												onPageChange={setIssuedPage}
												disabled={issued.isFetching}
											/>
										</div>
									) : null}
								</>
							)}
						</CardContent>
					</Card>
				</TabsContent>

				<TabsContent
					value="notifications"
					className="flex flex-col gap-4"
				>
					{onDemand ? (
						<SendInvitationsCard projectId={projectId} />
					) : null}
					<NotifyIssuedCard
						projectId={projectId}
						filter={notifyFilter}
					/>
				</TabsContent>

				<TabsContent value="requests">
					<CertificateRequestsList projectId={projectId} />
				</TabsContent>
			</Tabs>

			<ReissueCertificateDialog
				open={reissueDialog.open}
				onOpenChange={reissueDialog.onOpenChange}
				certificate={reissueDialog.target}
				roleOptions={reissueRoleOptions}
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
			<IssueCertificatesDialog
				open={issueDialogOpen}
				onOpenChange={(open) => {
					setIssueDialogOpen(open);
					// A confirmação do fechamento vale para a próxima
					// emissão, não para sempre.
					if (!open) setAcknowledgeClosure(false);
				}}
				count={selectedEligible}
				documentLabel={SCOPE_DOCUMENT_LABELS[scope]}
				notify={notifyOnIssue}
				onNotifyChange={setNotifyOnIssue}
				requiresClosureAcknowledgement={requiresClosureAcknowledgement}
				closureAcknowledged={acknowledgeClosure}
				onClosureAcknowledgedChange={setAcknowledgeClosure}
				isPending={issue.isPending}
				onConfirm={submitIssue}
			/>
			<NotifyCertificateDialog
				open={notifyDialog.open}
				onOpenChange={notifyDialog.onOpenChange}
				certificate={notifyDialog.target}
				isPending={notifyIssued.isPending}
				onConfirm={(target) =>
					notifyIssued.mutate({
						projectId,
						targets: [
							{
								userId: target.userId,
								issuanceBatchId: target.issuanceBatchId,
							},
						],
						resend: target.notified,
					})
				}
			/>
		</div>
	);
}
