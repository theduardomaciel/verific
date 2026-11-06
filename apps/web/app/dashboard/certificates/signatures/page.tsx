"use client";

import Link from "next/link";
import { useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

import { useDashboard } from "@/components/dashboard/dashboard-context";

import { trpc } from "@/lib/trpc/react";

export default function SignaturesPage() {
	const { projectId } = useDashboard();
	const utils = trpc.useUtils();
	const list = trpc.listSignatures.useQuery({ projectId });
	const requestUpload = trpc.requestImageUpload.useMutation();
	const create = trpc.createSignature.useMutation({
		onSuccess: async () => {
			setName("");
			setTitle("");
			setFile(null);
			await utils.listSignatures.invalidate();
			toast.success("Assinatura salva.");
		},
		onError: (error) => toast.error(error.message),
	});
	const remove = trpc.deleteSignature.useMutation({
		onSuccess: async () => {
			await utils.listSignatures.invalidate();
			toast.success("Assinatura removida.");
		},
		onError: (error) => toast.error(error.message),
	});

	const [name, setName] = useState("");
	const [title, setTitle] = useState("");
	const [file, setFile] = useState<File | null>(null);

	async function handleCreate() {
		if (!name.trim() || !file) {
			toast.error("Informe o nome e selecione um PNG.");
			return;
		}
		if (file.type !== "image/png") {
			toast.error("Assinatura deve ser PNG com fundo transparente.");
			return;
		}
		try {
			const { uploadUrl, publicUrl } = await requestUpload.mutateAsync({
				purpose: "signature-artwork",
				projectId,
				contentType: "image/png",
				contentLength: file.size,
			});
			const response = await fetch(uploadUrl, {
				method: "PUT",
				body: file,
				headers: { "Content-Type": "image/png" },
			});
			if (!response.ok)
				throw new Error(`Upload falhou (${response.status}).`);
			await create.mutateAsync({
				projectId,
				name: name.trim(),
				title: title.trim() || undefined,
				imageUrl: publicUrl,
			});
		} catch (error) {
			toast.error(error instanceof Error ? error.message : "Falha.");
		}
	}

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">Assinaturas</h1>
					<p className="text-muted-foreground text-sm">
						Biblioteca de assinaturas para os certificados. PNG com
						fundo transparente, inserida como imagem no modelo.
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
					<CardTitle>Nova assinatura</CardTitle>
				</CardHeader>
				<CardContent className="grid gap-2 sm:grid-cols-4">
					<Input
						placeholder="Nome"
						value={name}
						onChange={(event) => setName(event.target.value)}
					/>
					<Input
						placeholder="Cargo (opcional)"
						value={title}
						onChange={(event) => setTitle(event.target.value)}
					/>
					<Input
						type="file"
						accept="image/png"
						onChange={(event) =>
							setFile(event.target.files?.[0] ?? null)
						}
					/>
					<Button
						onClick={() => void handleCreate()}
						disabled={create.isPending}
					>
						{create.isPending ? "Salvando…" : "Salvar"}
					</Button>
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
