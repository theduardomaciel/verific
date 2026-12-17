"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import {
	ArrowUpRight,
	Award,
	Download,
	FileBadge,
	FileClock,
	Loader2,
	ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";

import type { RouterOutput } from "@verific/api";
import { buildWorkloadBreakdown } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";
import {
	buildWorkloadSummary,
	type CertificateRelationship,
	type WorkloadSummary,
} from "@verific/api/certificates/summary";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import {
	IssueCertificateCard,
	type CertificateOptionRef,
} from "@/components/certificates/issue-certificate-card";
import { RequestReviewCard } from "@/components/certificates/request-review-card";

import { downloadCertificatePdf } from "@/lib/certificates/download";
import { trpc } from "@/lib/trpc/react";
import { cn } from "@/lib/utils";

import { MyCertificatesSkeleton } from "./skeleton";

interface Props {
	/** Evento da rota `/certificados/[evento]`, resolvido no servidor. */
	projectId?: string;
	/** Nome do evento, para o título — a rota já o tem em mãos. */
	eventName?: string;
}

const KIND_LABELS: Record<string, string> = {
	participant: "Participação",
	monitor: "Monitoria",
	speaker: "Palestra",
};

type CertificateRow = NonNullable<RouterOutput["getMyCertificates"]>[number];

interface CertificateRowItemProps {
	certificate: CertificateRow;
	/** O que o documento cobre dentro do total do evento. */
	relationship: CertificateRelationship | undefined;
	/** Id do documento sendo baixado: trava os outros botões. */
	downloading: string | null;
	onDownload: (certificateId: string) => void;
	/** Destacado pelo cartão de emissão ("Ver certificado" numa opção já emitida). */
	highlighted?: boolean;
}

/** Um documento emitido: carga, código, o que cobre e as ações. */
function CertificateRowItem({
	certificate,
	relationship,
	downloading,
	onDownload,
	highlighted = false,
}: CertificateRowItemProps) {
	const rowRef = useRef<HTMLDivElement>(null);
	// Vindo do cartão de emissão, rola até o documento correspondente.
	useEffect(() => {
		if (highlighted) {
			rowRef.current?.scrollIntoView({
				behavior: "smooth",
				block: "center",
			});
		}
	}, [highlighted]);
	const breakdown =
		certificate.scope === "event"
			? buildWorkloadBreakdown(certificate.snapshot)
			: [];
	const activityLabel =
		certificate.activity?.name ?? certificate.snapshot.activities[0]?.title;
	const scopeLabel =
		certificate.scope === "event"
			? "Total do evento"
			: certificate.scope === "reception"
				? "Participação no evento"
				: (activityLabel ?? "Atividade");

	return (
		<div
			ref={rowRef}
			className={cn(
				"flex flex-col gap-3 p-3 transition duration-700 first:rounded-t-lg last:rounded-b-lg sm:flex-row sm:items-start sm:justify-between",
				highlighted && "bg-primary/5 ring-2 ring-primary ring-inset",
			)}
		>
			<div className="flex min-w-0 flex-col gap-1">
				<span className="font-medium">{scopeLabel}</span>
				<div className="flex flex-wrap items-center gap-x-2 gap-y-1">
					<span className="text-muted-foreground flex items-center gap-1 text-sm">
						<FileClock className="inline h-3.5 w-3.5" />
						{formatWorkloadMinutes(
							certificate.snapshot.workloadMinutes,
						)}
					</span>
					<Badge
						variant="outline"
						className="font-mono text-[0.7rem] font-normal tracking-tight"
					>
						{certificate.code.match(/.{1,4}/g)?.join("-")}
					</Badge>
					{relationship === "part" ? (
						<Badge variant="secondary" className="font-normal">
							no total do evento
						</Badge>
					) : null}
					{relationship === "additional" ? (
						<Badge variant="outline" className="font-normal">
							fora do total
						</Badge>
					) : null}
				</div>
				{certificate.snapshot.overrides?.workloadMinutes !==
				undefined ? (
					<span className="text-muted-foreground text-xs">
						Total ajustado pela organização.
					</span>
				) : null}
				{breakdown.length > 0 ? (
					<details className="mt-1">
						<summary className="text-primary hover:text-primary/80 cursor-pointer text-xs font-medium">
							Como a carga foi calculada
						</summary>
						<ul className="text-muted-foreground mt-1.5 flex flex-col gap-0.5 text-xs">
							{breakdown.map((line) => (
								<li key={line.key}>
									{line.label} —{" "}
									{formatWorkloadMinutes(line.minutes)}
									{line.meta ? ` (${line.meta})` : ""}
								</li>
							))}
						</ul>
					</details>
				) : null}
			</div>
			<div className="flex shrink-0 flex-wrap items-center gap-2">
				<Button asChild size="sm" variant="ghost">
					<Link href={`/validar/${certificate.code}`}>
						<ShieldCheck />
						Verificar
					</Link>
				</Button>
				<Button
					type="button"
					size="sm"
					variant="outline"
					disabled={downloading !== null}
					onClick={() => onDownload(certificate.id)}
				>
					{downloading === certificate.id ? (
						<Loader2 className="animate-spin" />
					) : (
						<Download />
					)}
					PDF
				</Button>
			</div>
		</div>
	);
}

interface KindSectionProps {
	kind: string;
	items: CertificateRow[];
	/** Resumo do evento inteiro: a carga oficial e o que cada documento cobre. */
	summary: WorkloadSummary;
	/** Rótulo do tipo: só quando ele distingue seções entre si. */
	showTitle: boolean;
	downloading: string | null;
	onDownload: (certificateId: string) => void;
	/** Documento a destacar, vindo do cartão de emissão. */
	highlightedCertificateId: string | null;
}

/** Documentos de um mesmo tipo: participação, monitoria ou palestra. */
function KindSection({
	kind,
	items,
	summary,
	showTitle,
	downloading,
	onDownload,
	highlightedCertificateId,
}: KindSectionProps) {
	const group = summary.groups.find((candidate) => candidate.kind === kind);
	// O total do evento vem primeiro: as partes aparecem como o que ele cobre.
	const ordered = [...items].sort(
		(a, b) => (a.scope === "event" ? 0 : 1) - (b.scope === "event" ? 0 : 1),
	);
	// Sem o documento do evento a carga oficial é uma soma que nenhuma linha
	// mostra sozinha: só aí o total precisa aparecer à parte. Com o total do
	// evento, a própria linha dele já é o número.
	const onlyActivities = !group?.eventCertificateId && items.length > 1;

	return (
		<section className="flex flex-col gap-2">
			{showTitle || onlyActivities ? (
				<div className="flex flex-wrap items-baseline justify-between gap-2">
					{showTitle ? (
						<h3 className="text-sm font-semibold">
							{KIND_LABELS[kind] ?? kind}
						</h3>
					) : null}
					{onlyActivities ? (
						<p className="text-muted-foreground text-sm">
							Carga total certificada:{" "}
							{formatWorkloadMinutes(group?.officialMinutes ?? 0)}
						</p>
					) : null}
				</div>
			) : null}

			<div className="divide-y overflow-hidden rounded-lg border">
				{ordered.map((certificate) => (
					<CertificateRowItem
						key={certificate.id}
						certificate={certificate}
						relationship={
							summary.byCertificateId[certificate.id]
								?.relationship
						}
						downloading={downloading}
						onDownload={onDownload}
						highlighted={
							certificate.id === highlightedCertificateId
						}
					/>
				))}
			</div>
		</section>
	);
}

export function MyCertificatesContent({ projectId, eventName }: Props) {
	const certificates = trpc.getMyCertificates.useQuery(undefined, {
		refetchOnWindowFocus: false,
	});
	// Mesma query do cartão de emissão: aqui ela serve para saber se a aba
	// "Emitir" tem o que mostrar. Com a organização emitindo, não tem.
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId: projectId ?? "" },
		{
			enabled: Boolean(projectId),
			refetchOnWindowFocus: false,
			retry: false,
		},
	);
	const [tab, setTab] = useState<string | null>(null);
	// Um download por vez: o PDF é gerado no primeiro acesso e pode demorar.
	const [downloading, setDownloading] = useState<string | null>(null);
	// Documento destacado na lista, vindo do "Ver certificado" do cartão de
	// emissão; trocar de aba manualmente limpa o destaque.
	const [highlightedCertificateId, setHighlightedCertificateId] = useState<
		string | null
	>(null);
	// O destaque é temporário: some sozinho depois de 1 segundo.
	useEffect(() => {
		if (!highlightedCertificateId) return;
		const timeout = setTimeout(
			() => setHighlightedCertificateId(null),
			1000,
		);
		return () => clearTimeout(timeout);
	}, [highlightedCertificateId]);

	async function downloadPdf(certificateId: string) {
		if (downloading) return;
		setDownloading(certificateId);
		try {
			await downloadCertificatePdf(certificateId);
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Não foi possível baixar o certificado.",
			);
		} finally {
			setDownloading(null);
		}
	}

	if (certificates.isPending) {
		return <MyCertificatesSkeleton withTabs={Boolean(projectId)} />;
	}

	if (certificates.isError) {
		return (
			<main className="container-d py-container-v">
				<p className="text-muted-foreground text-sm">
					Não foi possível carregar seus certificados.
				</p>
			</main>
		);
	}

	const visibleCertificates = projectId
		? certificates.data.filter(
				(certificate) => certificate.projectId === projectId,
			)
		: certificates.data;

	// "Ver certificado" numa opção já emitida: abre a aba "Seus certificados"
	// destacando o documento correspondente (mesmo tipo, escopo e atividade).
	function viewCertificateOf(option: CertificateOptionRef) {
		const match = visibleCertificates.find(
			(certificate) =>
				certificate.kind === option.kind &&
				certificate.scope === option.scope &&
				(certificate.activityId ?? null) ===
					(option.activityId ?? null),
		);
		setTab("certificates");
		setHighlightedCertificateId(match?.id ?? null);
	}

	// "Ver certificados" no diálogo de emissão: a lista abre destacando o
	// documento que acabou de sair (o id vem da emissão, não de uma busca).
	function viewIssuedCertificate(certificateId: string) {
		setTab("certificates");
		setHighlightedCertificateId(certificateId);
	}
	const projectRows = new Map<string, CertificateRow[]>();
	for (const certificate of visibleCertificates) {
		const rows = projectRows.get(certificate.projectId) ?? [];
		rows.push(certificate);
		projectRows.set(certificate.projectId, rows);
	}

	const groups = new Map<
		string,
		{
			name: string;
			url: string;
			summary: ReturnType<typeof buildWorkloadSummary>;
			kinds: Map<string, CertificateRow[]>;
		}
	>();
	for (const [rowProjectId, rows] of projectRows) {
		const kinds = new Map<string, CertificateRow[]>();
		for (const certificate of rows) {
			const kindRows = kinds.get(certificate.kind) ?? [];
			kindRows.push(certificate);
			kinds.set(certificate.kind, kindRows);
		}
		groups.set(rowProjectId, {
			name: rows[0]!.project.name,
			url: rows[0]!.project.url,
			summary: buildWorkloadSummary(rows),
			kinds,
		});
	}

	// Sem resposta (carregando ou falhou) a aba fica: o cartão de emissão tem
	// o próprio estado de erro, e sumir com a aba por uma falha de rede seria
	// pior do que mostrar o cartão vazio.
	const issuanceMode = offer.data?.event.issuanceMode;
	const canEmit =
		Boolean(projectId) &&
		(issuanceMode === undefined || issuanceMode === "on_demand");
	const activeTab = canEmit ? (tab ?? "emit") : "certificates";

	const hasNoCertificates = certificates.data.length === 0;
	const hasNoMatches = !hasNoCertificates && visibleCertificates.length === 0;

	return (
		<main className="container-p py-container-v flex flex-col gap-6">
			<Tabs
				value={activeTab}
				onValueChange={(value) => {
					setTab(value);
					setHighlightedCertificateId(null);
				}}
				className="gap-6"
			>
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div>
						<h1 className="text-2xl font-semibold">
							{eventName ?? "Meus certificados"}
						</h1>
						<p className="text-muted-foreground text-sm">
							{eventName
								? canEmit
									? "Emita ou baixe seus certificados deste evento"
									: "Os certificados deste evento aparecem aqui assim que a organização emitir"
								: "Certificados emitidos para você, agrupados por evento"}
						</p>
					</div>
					{canEmit ? (
						<TabsList className="w-full sm:w-fit">
							<TabsTrigger value="emit">
								<FileBadge />
								Emitir
							</TabsTrigger>
							<TabsTrigger value="certificates">
								<Award />
								Seus certificados
							</TabsTrigger>
						</TabsList>
					) : null}
				</div>

				{/* {projectId && !hasNoMatches ? (
					<div className="bg-muted/50 flex flex-wrap items-center justify-between gap-3 rounded-md border px-4 py-3 text-sm">
						<span className="text-muted-foreground">
							Mostrando apenas os certificados deste evento.
						</span>
						<Link
							className="text-primary underline"
							href="/certificados"
						>
							Ver todos
						</Link>
					</div>
				) : null} */}

				{projectId && canEmit ? (
					<TabsContent value="emit" className="flex flex-col gap-6">
						<IssueCertificateCard
							projectId={projectId}
							onViewCertificates={viewIssuedCertificate}
							onViewCertificate={viewCertificateOf}
						/>
						<RequestReviewCard projectId={projectId} />
					</TabsContent>
				) : null}

				<TabsContent
					value="certificates"
					className="flex flex-col gap-6"
				>
					{groups.size === 0 ? (
						<Card className="rounded-lg">
							<CardContent className="text-muted-foreground flex flex-col gap-3 px-6 text-sm">
								{hasNoMatches ? (
									<>
										<p>
											Nenhum certificado encontrado para
											este evento.
										</p>
										<Link
											className="text-primary underline"
											href="/certificados"
										>
											Ver todos os certificados
										</Link>
									</>
								) : (
									<p>
										Você ainda não tem certificados
										emitidos.
									</p>
								)}
							</CardContent>
						</Card>
					) : (
						[...groups.entries()].map(([groupId, group]) => (
							<Card key={groupId}>
								<CardHeader>
									<CardTitle className="flex items-center justify-between gap-3">
										<span>{group.name}</span>
										{/* Na rota do evento o link levaria à própria página. */}
										{projectId ? null : (
											<Button
												asChild
												size="sm"
												variant="ghost"
											>
												<Link
													href={`/certificados/${group.url}`}
												>
													Só deste evento
													<ArrowUpRight />
												</Link>
											</Button>
										)}
									</CardTitle>
								</CardHeader>
								<CardContent className="flex flex-col gap-4">
									{[...group.kinds.entries()].map(
										([kind, items]) => (
											<KindSection
												key={kind}
												kind={kind}
												items={items}
												summary={group.summary}
												// Quem só participou não precisa saber
												// que o tipo é "participação".
												showTitle={
													group.kinds.size > 1 ||
													kind !== "participant"
												}
												downloading={downloading}
												onDownload={downloadPdf}
												highlightedCertificateId={
													highlightedCertificateId
												}
											/>
										),
									)}
									<RequestReviewCard projectId={groupId} />
								</CardContent>
							</Card>
						))
					)}
					{/* Sem a aba de emissão, o pedido de revisão vive aqui, abaixo
					    da lista: ele não depende de quem emite o documento. */}
					{projectId && !canEmit && groups.size === 0 ? (
						<RequestReviewCard projectId={projectId} />
					) : null}
				</TabsContent>
			</Tabs>
		</main>
	);
}
