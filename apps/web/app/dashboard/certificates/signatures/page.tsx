"use client";

import Link from "next/link";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { SignatureForm } from "@/components/certificates/signature-form";
import { SignatureRequestsCard } from "@/components/certificates/signature-requests-card";
import { useDashboard } from "@/components/dashboard/dashboard-context";

import { trpc } from "@/lib/trpc/react";

export default function SignaturesPage() {
	const { projectId } = useDashboard();
	const utils = trpc.useUtils();
	const list = trpc.listSignatures.useQuery({ projectId });
	const remove = trpc.deleteSignature.useMutation({
		onSuccess: async () => {
			await utils.listSignatures.invalidate();
			toast.success("Assinatura removida.");
		},
		onError: (error) => toast.error(error.message),
	});

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">Assinaturas</h1>
					<p className="text-muted-foreground text-sm">
						Assinaturas usadas nos modelos de certificado. Envie uma
						imagem com fundo transparente e insira o bloco de
						assinatura no editor.
					</p>
				</div>
				<Link
					className="text-primary text-sm underline"
					href="/dashboard/certificates"
				>
					Voltar para certificados
				</Link>
			</div>

			{/* Convites por link primeiro: é o caminho que produz assinatura
			    com rastro. O upload manual continua abaixo, para quem só tem o
			    PNG. */}
			<SignatureRequestsCard projectId={projectId} />

			<Card>
				<CardHeader>
					<CardTitle>Assinatura enviada pelo painel</CardTitle>
					<p className="text-muted-foreground text-sm">
						Imagem enviada pela organização. O certificado imprime a
						imagem e o nome, mas não a declaração de assinatura
						eletrônica: essa imagem não foi conferida com quem ela
						representa.
					</p>
				</CardHeader>
				<CardContent>
					<SignatureForm projectId={projectId} />
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Salvas</CardTitle>
				</CardHeader>
				<CardContent className="grid gap-3 sm:grid-cols-2">
					{(list.data ?? []).map((signature) => (
						<div
							key={signature.id}
							className="flex items-center gap-3 rounded-md border p-3"
						>
							{/* oxlint-disable-next-line next/no-img-element -- assinatura hospedada fora do next/image */}
							<img
								src={signature.imageUrl}
								alt={signature.name}
								className="h-12 w-32 bg-white object-contain"
							/>
							<div className="min-w-0 flex-1">
								<p className="truncate text-sm font-medium">
									{signature.name}
								</p>
								{signature.title ? (
									<p className="text-muted-foreground truncate text-xs">
										{signature.title}
									</p>
								) : null}
								<p className="text-muted-foreground truncate text-xs">
									{signature.origin === "remote"
										? "Coletada por link"
										: "Enviada pelo painel"}
								</p>
							</div>
							<Button
								size="sm"
								variant="destructive"
								onClick={() =>
									remove.mutate({ signatureId: signature.id })
								}
							>
								Remover
							</Button>
						</div>
					))}
					{(list.data ?? []).length === 0 && !list.isPending ? (
						<p className="text-muted-foreground text-sm">
							Nenhuma assinatura ainda.
						</p>
					) : null}
				</CardContent>
			</Card>
		</div>
	);
}
