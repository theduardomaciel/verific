"use client";

import Link from "next/link";
import { useParams } from "next/navigation";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { trpc } from "@/lib/trpc/react";

export default function CertificateExportPage() {
	const params = useParams<{ exportId: string }>();
	const status = trpc.getCertificateExportStatus.useQuery(
		{ exportId: params.exportId },
		{
			refetchInterval: (query) => {
				const value = query.state.data?.status;
				return value === "ready" || value === "failed" ? false : 2000;
			},
		},
	);

	if (status.isPending) {
		return (
			<main className="container-d py-container-v">
				<p className="text-muted-foreground text-sm">
					Carregando exportação…
				</p>
			</main>
		);
	}

	if (status.isError || !status.data) {
		return (
			<main className="container-d py-container-v">
				<p className="text-muted-foreground text-sm">
					Exportação não encontrada.
				</p>
			</main>
		);
	}

	const data = status.data;
	const done = data.completed + data.failed;
	const percent = data.total > 0 ? Math.round((done / data.total) * 100) : 0;

	return (
		<main className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">Exportação ZIP</h1>
					<p className="text-muted-foreground text-sm">
						{data.status === "ready"
							? "O arquivo está pronto para download."
							: data.status === "failed"
								? "A exportação falhou."
								: "Gerando os PDFs em segundo plano…"}
					</p>
				</div>
				<Link
					className="text-primary text-sm underline"
					href="/dashboard/certificates"
				>
					Voltar para certificados
				</Link>
			</div>

			<Card>
				<CardHeader>
					<CardTitle>Progresso</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<div className="bg-muted h-3 overflow-hidden rounded-full">
						<div
							className="bg-primary h-full transition-all"
							style={{ width: `${percent}%` }}
						/>
					</div>
					<p className="text-sm">
						{done} de {data.total} certificados · {data.failed}{" "}
						falha(s)
					</p>
					{data.error ? (
						<p className="text-destructive text-sm">{data.error}</p>
					) : null}
					<div className="flex gap-2">
						{data.status === "ready" ? (
							<Button asChild>
								<a
									href={`/api/certificates/exports/${data.id}/download`}
								>
									Baixar ZIP
								</a>
							</Button>
						) : null}
						<Button asChild variant="outline">
							<Link href="/dashboard/certificates">Voltar</Link>
						</Button>
					</div>
				</CardContent>
			</Card>
		</main>
	);
}
