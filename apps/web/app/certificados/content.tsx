"use client";

import Link from "next/link";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

import { trpc } from "@/lib/trpc/react";

interface Props {
	/** Filtro opcional vindo de `?evento=`: project id ou URL do evento. */
	eventFilter?: string;
}

export function MyCertificatesContent({ eventFilter }: Props) {
	const certificates = trpc.getMyCertificates.useQuery(undefined, {
		refetchOnWindowFocus: false,
	});

	if (certificates.isPending) {
		return (
			<main className="container-d py-container-v flex flex-col gap-4">
				<Skeleton className="h-10 w-64" />
				<Skeleton className="h-48 w-full" />
			</main>
		);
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

	const groups = new Map<
		string,
		{
			name: string;
			url: string;
			items: typeof certificates.data;
		}
	>();
	for (const certificate of visibleCertificates) {
		const group = groups.get(certificate.projectId) ?? {
			name: certificate.project.name,
			url: certificate.project.url,
			items: [],
		};
		group.items.push(certificate);
		groups.set(certificate.projectId, group);
	}

	const hasNoCertificates = certificates.data.length === 0;
	const hasNoMatches = !hasNoCertificates && visibleCertificates.length === 0;

	return (
		<main className="container-d py-container-v flex flex-col gap-6">
			<div>
				<h1 className="text-2xl font-semibold">Meus certificados</h1>
				<p className="text-muted-foreground text-sm">
					Certificados emitidos para você, agrupados por evento.
				</p>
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

			{groups.size === 0 ? (
				<Card>
					<CardContent className="text-muted-foreground flex flex-col gap-3 p-6 text-sm">
						{hasNoMatches ? (
							<>
								<p>
									Nenhum certificado encontrado para este
									evento.
								</p>
								<Link
									className="text-primary underline"
									href="/certificados"
								>
									Ver todos os certificados
								</Link>
							</>
						) : (
							<p>Você ainda não tem certificados emitidos.</p>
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
						<CardContent className="flex flex-col gap-3">
							{group.items.map((certificate) => (
								<div
									key={certificate.id}
									className="flex flex-col gap-2 rounded-md border p-3 sm:flex-row sm:items-center sm:justify-between"
								>
									<div className="flex flex-col gap-0.5">
										<span className="font-medium">
											{certificate.kind === "participant"
												? "Participação"
												: certificate.kind === "monitor"
													? "Monitoria"
													: "Palestra"}
											{certificate.activity
												? ` · ${certificate.activity.name}`
												: ""}
										</span>
										<span className="text-muted-foreground text-sm">
											{formatWorkloadMinutes(
												certificate.snapshot
													.workloadMinutes,
											)}{" "}
											· código {certificate.code}
										</span>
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
											Baixar PDF
										</a>
									</div>
								</div>
							))}
						</CardContent>
					</Card>
				))
			)}
		</main>
	);
}
