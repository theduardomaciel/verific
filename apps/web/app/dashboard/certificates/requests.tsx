"use client";

import Link from "next/link";
import { useState } from "react";

import { Loader2 } from "lucide-react";
import { toast } from "sonner";

import type { RouterOutput } from "@verific/api";
import {
	CERTIFICATE_REQUEST_REASON_LABELS,
	CERTIFICATE_REQUEST_STATUS_LABELS,
	type CertificateRequestStatus,
} from "@verific/drizzle/certificate-requests";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
	Table,
	TableBody,
	TableCell,
	TableHead,
	TableHeader,
	TableRow,
} from "@/components/ui/table";

import { TablePagination } from "@/components/dashboard/pagination";

import { pluralize } from "@/lib/i18n";
import { trpc } from "@/lib/trpc/react";

/**
 * Fila de pedidos de revisão da carga horária.
 *
 * O pedido não altera nada: quem muda a carga é a presença. Resolver aqui é
 * dizer "olhei"; a correção de verdade acontece na chamada da atividade, e os
 * atalhos levam direto para lá.
 */

const PAGE_SIZE = 10;

const STATUS_TABS: CertificateRequestStatus[] = [
	"open",
	"resolved",
	"dismissed",
];

/** "3 solicitações abertas." */
const STATUS_SUMMARY: Record<
	CertificateRequestStatus,
	{ one: string; many: string }
> = {
	open: { one: "aberta", many: "abertas" },
	resolved: { one: "resolvida", many: "resolvidas" },
	dismissed: { one: "dispensada", many: "dispensadas" },
};

type RequestRow = RouterOutput["listCertificateRequests"]["requests"][number];

export function CertificateRequestsList({ projectId }: { projectId: string }) {
	const utils = trpc.useUtils();
	const [status, setStatus] = useState<CertificateRequestStatus>("open");
	const [page, setPage] = useState(1);

	const list = trpc.listCertificateRequests.useQuery(
		{ projectId, status, page, pageSize: PAGE_SIZE },
		{ refetchOnWindowFocus: false },
	);

	const resolve = trpc.resolveCertificateRequest.useMutation({
		onSuccess: async () => {
			await Promise.all([
				utils.listCertificateRequests.invalidate(),
				utils.getMyCertificates.invalidate(),
			]);
			toast.success("Pedido finalizado.");
		},
		onError: (error) => {
			toast.error(
				error.message || "Não foi possível finalizar o pedido.",
			);
		},
	});

	const total = list.data?.total ?? 0;
	const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));

	return (
		<Card className="overflow-hidden">
			<CardContent className="flex flex-col gap-4 p-0">
				<div className="flex flex-wrap items-center gap-2 px-4 pt-4">
					{STATUS_TABS.map((option) => (
						<Button
							key={option}
							size="sm"
							variant={status === option ? "default" : "outline"}
							onClick={() => {
								setStatus(option);
								setPage(1);
							}}
						>
							{CERTIFICATE_REQUEST_STATUS_LABELS[option]}
						</Button>
					))}
					{list.isFetching ? (
						<Loader2 className="text-muted-foreground animate-spin" />
					) : null}
				</div>

				{list.isPending ? (
					<div className="text-muted-foreground px-4 pb-4 text-sm">
						Carregando solicitações…
					</div>
				) : list.isError ? (
					<div className="text-destructive flex flex-col gap-2 px-4 pb-4 text-sm">
						<p>Não foi possível carregar as solicitações.</p>
						<Button
							variant="outline"
							size="sm"
							className="self-start"
							onClick={() => void list.refetch()}
						>
							Tentar novamente
						</Button>
					</div>
				) : (list.data?.requests.length ?? 0) === 0 ? (
					<div className="text-muted-foreground px-4 pb-4 text-sm">
						{status === "open"
							? "Nenhuma solicitação aberta."
							: "Nada por aqui."}
					</div>
				) : (
					<>
						<Table className="[&_td]:px-4 [&_td]:py-3 [&_th]:px-4">
							<TableHeader className="bg-muted/50">
								<TableRow>
									<TableHead>Participante</TableHead>
									<TableHead>Motivo</TableHead>
									<TableHead>Atividade</TableHead>
									<TableHead>Mensagem</TableHead>
									<TableHead className="text-right">
										Ações
									</TableHead>
								</TableRow>
							</TableHeader>
							<TableBody>
								{list.data?.requests.map((request) => (
									<RequestTableRow
										key={request.id}
										request={request}
										isPending={resolve.isPending}
										onResolve={(next) =>
											resolve.mutate({
												projectId,
												requestId: request.id,
												status: next,
											})
										}
									/>
								))}
							</TableBody>
						</Table>

						{pageCount > 1 ? (
							<div className="px-4 pb-4">
								<TablePagination
									currentPage={page}
									totalPages={pageCount}
									onPageChange={setPage}
									disabled={list.isFetching}
								/>
							</div>
						) : null}
					</>
				)}

				{total > 0 ? (
					<p className="text-muted-foreground px-4 pb-4 text-xs">
						{total}{" "}
						{pluralize(total, "solicitação", "solicitações")}{" "}
						{pluralize(
							total,
							STATUS_SUMMARY[status].one,
							STATUS_SUMMARY[status].many,
						)}
						.
					</p>
				) : null}
			</CardContent>
		</Card>
	);
}

function RequestTableRow({
	request,
	isPending,
	onResolve,
}: {
	request: RequestRow;
	isPending: boolean;
	onResolve: (status: "resolved" | "dismissed") => void;
}) {
	const date = new Intl.DateTimeFormat("pt-BR", {
		day: "2-digit",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
	}).format(new Date(request.createdAt));

	return (
		<TableRow>
			<TableCell className="align-top">
				<div className="flex flex-col gap-0.5">
					{request.participantId ? (
						<Link
							className="text-primary underline"
							href={`/dashboard/participants/${request.participantId}`}
						>
							{request.participantName}
						</Link>
					) : (
						<span>{request.participantName}</span>
					)}
					<span className="text-muted-foreground text-xs">
						{date}
					</span>
				</div>
			</TableCell>
			<TableCell className="align-top">
				<div className="flex flex-col items-start gap-1">
					<span>
						{CERTIFICATE_REQUEST_REASON_LABELS[request.reason]}
					</span>
					{request.status !== "open" ? (
						<Badge variant="outline">
							{CERTIFICATE_REQUEST_STATUS_LABELS[request.status]}
							{request.resolvedByName
								? ` · ${request.resolvedByName}`
								: ""}
						</Badge>
					) : null}
				</div>
			</TableCell>
			<TableCell className="align-top">
				{request.activityId ? (
					<Link
						className="text-primary underline"
						href={`/dashboard/activities/${request.activityId}`}
					>
						{request.activityName}
					</Link>
				) : (
					<span className="text-muted-foreground">Evento todo</span>
				)}
			</TableCell>
			<TableCell className="max-w-80 align-top">
				<span className="text-sm whitespace-pre-wrap">
					{request.message ?? "—"}
				</span>
			</TableCell>
			<TableCell className="align-top">
				<div className="flex justify-end gap-2">
					{request.status === "open" ? (
						<>
							<Button
								size="sm"
								variant="outline"
								disabled={isPending}
								onClick={() => onResolve("dismissed")}
							>
								Dispensar
							</Button>
							<Button
								size="sm"
								disabled={isPending}
								onClick={() => onResolve("resolved")}
							>
								Marcar como resolvido
							</Button>
						</>
					) : (
						<span className="text-muted-foreground text-sm">
							Finalizado
						</span>
					)}
				</div>
			</TableCell>
		</TableRow>
	);
}
