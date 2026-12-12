"use client";

import Image from "next/image";
import Link from "next/link";
import type { CSSProperties } from "react";

import { Award, FileBadge } from "lucide-react";

import type { RouterOutput } from "@verific/api";
import { buildWorkloadBreakdown } from "@verific/api/certificates/breakdown";
import { formatWorkloadMinutes } from "@verific/api/certificates/format";
import {
	buildWorkloadSummary,
	type WorkloadSummaryGroup,
} from "@verific/api/certificates/summary";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { IssueCertificateCard } from "@/components/certificates/issue-certificate-card";
import { RequestReviewCard } from "@/components/certificates/request-review-card";

import { isProjectId } from "@/lib/project-filter";
import { trpc } from "@/lib/trpc/react";

import { MyCertificatesSkeleton } from "./skeleton";

import type { EventBranding } from "./branding";

interface Props {
	/** Filtro opcional vindo de `?evento=`: project id ou URL do evento. */
	eventFilter?: string;
	/** Evento do filtro: nome, logo e tema. Resolvida no servidor. */
	branding?: EventBranding | null;
}

const KIND_LABELS: Record<string, string> = {
	participant: "Participação",
	monitor: "Monitoria",
	speaker: "Palestra",
};

type CertificateRow = NonNullable<RouterOutput["getMyCertificates"]>[number];

interface KindGroup {
	summary: WorkloadSummaryGroup;
	items: CertificateRow[];
}

export function MyCertificatesContent({ eventFilter, branding }: Props) {
	const certificates = trpc.getMyCertificates.useQuery(undefined, {
		refetchOnWindowFocus: false,
	});

	// `?evento=` aceita o id do evento ou a URL dele. Só o id serve para
	// procurar o que ainda pode ser emitido: o convite leva o id.
	const emitProjectId =
		eventFilter && isProjectId(eventFilter) ? eventFilter : null;
	// Mesma query dos cartões de emissão — o React Query reaproveita o
	// resultado. Serve ao título: traz o nome do evento mesmo sem documento
	// emitido, quando nenhum certificado tem o nome para dar.
	const offer = trpc.getMyCertificateOffer.useQuery(
		{ projectId: emitProjectId ?? "" },
		{
			enabled: Boolean(emitProjectId),
			refetchOnWindowFocus: false,
			retry: false,
		},
	);

	if (certificates.isPending) {
		return <MyCertificatesSkeleton />;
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

	const visibleCertificates = eventFilter
		? certificates.data.filter(
				(certificate) =>
					certificate.projectId === eventFilter ||
					certificate.project.url === eventFilter,
			)
		: certificates.data;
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
			kinds: Map<string, KindGroup>;
		}
	>();
	for (const [projectId, rows] of projectRows) {
		const summary = buildWorkloadSummary(rows);
		const kinds = new Map<string, KindGroup>();
		for (const certificate of rows) {
			const kindGroup = kinds.get(certificate.kind) ?? {
				summary: summary.groups.find(
					(candidate) => candidate.kind === certificate.kind,
				) ?? {
					kind: certificate.kind,
					officialMinutes: 0,
					eventCertificateId: null,
					eventCertificateCode: null,
					activityCertificateCount: 0,
				},
				items: [],
			};
			kindGroup.items.push(certificate);
			kinds.set(certificate.kind, kindGroup);
		}
		groups.set(projectId, {
			name: rows[0]!.project.name,
			url: rows[0]!.project.url,
			summary,
			kinds,
		});
	}

	const hasNoCertificates = certificates.data.length === 0;
	const hasNoMatches = !hasNoCertificates && visibleCertificates.length === 0;
	// Com o filtro por evento o título é o nome dele; sem filtro a página é a
	// lista de tudo, agrupada por evento. A marca vem do servidor quando o
	// evento existe; a oferta e o próprio certificado cobrem o resto.
	const eventName =
		branding?.name ??
		(eventFilter
			? (offer.data?.event.name ??
				visibleCertificates[0]?.project.name ??
				null)
			: null);

	return (
		<main
			className="container-p py-container-v flex flex-col gap-6"
			style={branding?.cssVars as CSSProperties | undefined}
		>
			<Tabs
				defaultValue={emitProjectId ? "emit" : "certificates"}
				className="gap-6"
			>
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div className="flex items-center gap-4">
						{branding?.logo ? (
							<>
								<Image
									src={branding.logo.url}
									width={branding.logo.width}
									height={branding.logo.height}
									alt=""
									className={
										branding.darkLogo
											? "h-10 w-auto max-w-40 object-contain dark:hidden"
											: "h-10 w-auto max-w-40 object-contain"
									}
								/>
								{branding.darkLogo ? (
									<Image
										src={branding.darkLogo.url}
										width={branding.darkLogo.width}
										height={branding.darkLogo.height}
										alt=""
										className="hidden h-10 w-auto max-w-40 object-contain dark:block"
									/>
								) : null}
							</>
						) : null}
						<div>
							<h1 className="text-2xl font-semibold">
								{eventName ?? "Meus certificados"}
							</h1>
							<p className="text-muted-foreground text-sm">
								{eventName
									? "Emita ou baixe seus certificados deste evento"
									: "Certificados emitidos para você, agrupados por evento"}
							</p>
						</div>
					</div>
					{emitProjectId ? (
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

				{eventFilter && !hasNoMatches ? (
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
				) : null}

				{emitProjectId ? (
					<TabsContent value="emit" className="flex flex-col gap-6">
						<IssueCertificateCard projectId={emitProjectId} />
						<RequestReviewCard projectId={emitProjectId} />
					</TabsContent>
				) : null}

				<TabsContent
					value="certificates"
					className="flex flex-col gap-6"
				>
					{groups.size === 0 ? (
						<Card>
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
						[...groups.entries()].map(([projectId, group]) => (
							<Card key={projectId}>
								<CardHeader>
									<CardTitle className="flex items-center justify-between gap-3">
										<span>{group.name}</span>
										<Link
											className="text-primary text-sm font-normal underline"
											href={`/${group.url}`}
										>
											Ver evento
										</Link>
									</CardTitle>
								</CardHeader>
								<CardContent className="flex flex-col gap-4">
									{[...group.kinds.entries()].map(
										([kind, kindGroup]) => {
											const ordered = [
												...kindGroup.items,
											].sort(
												(a, b) =>
													(a.scope === "event"
														? 0
														: 1) -
													(b.scope === "event"
														? 0
														: 1),
											);
											const onlyActivities =
												kindGroup.summary
													.eventCertificateId ===
													null &&
												kindGroup.items.length > 1;
											return (
												<div
													key={kind}
													className="flex flex-col gap-2 rounded-md border p-3"
												>
													<div className="flex flex-wrap items-center justify-between gap-2">
														<span className="font-medium">
															{KIND_LABELS[
																kind
															] ?? kind}
														</span>
														<span className="text-sm">
															{kindGroup.summary
																.eventCertificateId
																? "Carga oficial do evento"
																: "Carga total certificada"}{" "}
															{formatWorkloadMinutes(
																kindGroup
																	.summary
																	.officialMinutes,
															)}
														</span>
													</div>

													{ordered.map(
														(certificate) => {
															const info =
																group.summary
																	.byCertificateId[
																	certificate
																		.id
																];
															const breakdown =
																certificate.scope ===
																"event"
																	? buildWorkloadBreakdown(
																			certificate.snapshot,
																		)
																	: [];
															const activityLabel =
																certificate
																	.activity
																	?.name ??
																certificate
																	.snapshot
																	.activities[0]
																	?.title;
															return (
																<div
																	key={
																		certificate.id
																	}
																	className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-start sm:justify-between"
																>
																	<div className="flex flex-col gap-0.5">
																		<span className="font-medium">
																			{certificate.scope ===
																			"event"
																				? "Total do evento"
																				: certificate.scope ===
																					  "reception"
																					? "Participação no evento"
																					: (activityLabel ??
																						"Atividade")}
																		</span>
																		<span className="text-muted-foreground text-sm">
																			{formatWorkloadMinutes(
																				certificate
																					.snapshot
																					.workloadMinutes,
																			)}{" "}
																			·
																			código{" "}
																			{
																				certificate.code
																			}
																			{info?.relationship ===
																			"part"
																				? " · já incluída no total do evento"
																				: ""}
																			{info?.relationship ===
																			"additional"
																				? " · fora do total do evento"
																				: ""}
																		</span>
																		{certificate
																			.snapshot
																			.overrides
																			?.workloadMinutes !==
																		undefined ? (
																			<span className="text-muted-foreground text-xs">
																				Total
																				ajustado
																				pela
																				organização.
																			</span>
																		) : null}
																		{certificate.scope ===
																			"event" &&
																		breakdown.length >
																			0 ? (
																			<details className="mt-1">
																				<summary className="text-primary cursor-pointer text-xs">
																					Como
																					a
																					carga
																					foi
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
																			</details>
																		) : null}
																	</div>
																	<div className="flex gap-3 text-sm">
																		<Link
																			className="text-primary underline"
																			href={`/validar/${certificate.code}`}
																		>
																			Verificar
																		</Link>
																		<a
																			className="text-primary underline"
																			href={`/api/certificates/${certificate.id}/pdf`}
																		>
																			Baixar
																			PDF
																		</a>
																	</div>
																</div>
															);
														},
													)}

													{onlyActivities ? (
														<p className="text-muted-foreground text-xs">
															Sem o total do
															evento: a carga
															oficial é a soma das
															atividades
															certificadas.
														</p>
													) : null}
												</div>
											);
										},
									)}
									<RequestReviewCard projectId={projectId} />
								</CardContent>
							</Card>
						))
					)}
				</TabsContent>
			</Tabs>
		</main>
	);
}
