"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";

import { toast } from "sonner";

import {
	parseCertificateTemplateLayout,
	type CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

import { useDashboard } from "@/components/dashboard/dashboard-context";

import { trpc } from "@/lib/trpc/react";

type Kind = "participant" | "monitor" | "speaker";

function isKind(value: string): value is Kind {
	return (
		value === "participant" || value === "monitor" || value === "speaker"
	);
}

export default function CertificateTemplatePage() {
	const params = useParams<{ kind: string }>();
	const { projectId } = useDashboard();
	const [scope, setScope] = useState<"event" | "activity">("event");
	const kind = isKind(params.kind) ? params.kind : "participant";

	const query = trpc.getCertificateTemplate.useQuery({
		projectId,
		kind,
		scope,
	});

	if (query.isPending) {
		return (
			<div className="container-d py-container-v flex flex-col gap-4">
				<Skeleton className="h-10 w-64" />
				<Skeleton className="h-96 w-full" />
			</div>
		);
	}

	if (query.isError || !query.data) {
		return (
			<p className="text-muted-foreground container-d py-container-v text-sm">
				Não foi possível carregar o modelo.
			</p>
		);
	}

	return (
		<TemplateForm
			key={`${kind}-${scope}`}
			projectId={projectId}
			kind={kind}
			scope={scope}
			initial={parseCertificateTemplateLayout(query.data.layout)}
			onScopeChange={setScope}
		/>
	);
}

function TemplateForm({
	projectId,
	kind,
	scope,
	initial,
	onScopeChange,
}: {
	projectId: string;
	kind: Kind;
	scope: "event" | "activity";
	initial: CertificateTemplateLayout;
	onScopeChange: (scope: "event" | "activity") => void;
}) {
	const utils = trpc.useUtils();
	const [layout, setLayout] = useState(initial);
	const save = trpc.saveCertificateTemplate.useMutation({
		onSuccess: async () => {
			await utils.getCertificateTemplate.invalidate();
			toast.success("Modelo salvo e publicado.");
		},
		onError: (error) =>
			toast.error(error.message || "Não foi possível salvar o modelo."),
	});
	const requestUpload = trpc.requestImageUpload.useMutation();
	const [uploading, setUploading] = useState(false);

	async function uploadArtwork(file: File | undefined) {
		if (!file) return;
		const contentType =
			file.type === "application/pdf"
				? "application/pdf"
				: file.type === "image/jpeg"
					? "image/jpeg"
					: file.type === "image/png"
						? "image/png"
						: null;
		if (!contentType) {
			toast.error("Envie PNG, JPG ou PDF.");
			return;
		}
		setUploading(true);
		try {
			const { uploadUrl, publicUrl } = await requestUpload.mutateAsync({
				purpose: "badge-artwork",
				projectId,
				contentType,
				contentLength: file.size,
			});
			const response = await fetch(uploadUrl, {
				method: "PUT",
				body: file,
				headers: { "Content-Type": contentType },
			});
			if (!response.ok) {
				throw new Error(`Upload falhou (HTTP ${response.status}).`);
			}
			setLayout((current) => ({
				...current,
				artworkUrl: publicUrl,
			}));
			toast.success("Arte enviada.");
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Falha no upload.",
			);
		} finally {
			setUploading(false);
		}
	}

	const element = (id: string) =>
		layout.elements.find((item) => item.id === id);

	const updateElement = (id: string, patch: Record<string, unknown>) => {
		setLayout((current) => ({
			...current,
			elements: current.elements.map((item) =>
				item.id === id ? { ...item, ...patch } : item,
			),
		}));
	};

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">
						Modelo de certificado
					</h1>
					<p className="text-muted-foreground text-sm">
						{kind === "participant"
							? "Participação"
							: kind === "monitor"
								? "Monitoria"
								: "Palestra"}{" "}
						·{" "}
						{scope === "event" ? "evento inteiro" : "por atividade"}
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
					<CardTitle>Configuração</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<label className="flex max-w-xs flex-col gap-1 text-sm">
						Escopo
						<select
							className="border-input bg-background h-9 rounded-md border px-3"
							value={scope}
							onChange={(event) =>
								onScopeChange(
									event.target.value as "event" | "activity",
								)
							}
						>
							<option value="event">Evento inteiro</option>
							<option value="activity">Por atividade</option>
						</select>
					</label>

					<div className="flex flex-col gap-2">
						<Label>Arte de fundo</Label>
						<input
							type="file"
							accept="image/png,image/jpeg,application/pdf"
							disabled={uploading}
							onChange={(event) => {
								void uploadArtwork(event.target.files?.[0]);
								event.target.value = "";
							}}
							className="text-sm"
						/>
						<p className="text-muted-foreground text-xs">
							Ideal 3508 × 2480 px (300 dpi). A arte pode conter
							título, linhas e assinaturas; o app sobrepõe nome,
							textos e verificação.
						</p>
						{layout.artworkUrl ? (
							layout.artworkUrl.endsWith(".pdf") ? (
								<a
									className="text-primary text-sm underline"
									href={layout.artworkUrl}
									target="_blank"
									rel="noreferrer"
								>
									Ver arte enviada
								</a>
							) : (
								// oxlint-disable-next-line next/no-img-element -- arte de impressão pode vir de host fora do next/image
								<img
									src={layout.artworkUrl}
									alt="Arte do certificado"
									className="w-full max-w-xl rounded-md border"
								/>
							)
						) : null}
						{uploading ? (
							<p className="text-muted-foreground text-xs">
								Enviando arte…
							</p>
						) : null}
					</div>

					<div className="grid gap-4 sm:grid-cols-2">
						<label className="flex flex-col gap-1 text-sm">
							Texto de introdução
							<textarea
								className="border-input bg-background min-h-24 rounded-md border p-2"
								value={element("intro")?.content ?? ""}
								onChange={(event) =>
									updateElement("intro", {
										content: event.target.value,
									})
								}
							/>
						</label>
						<label className="flex flex-col gap-1 text-sm">
							Texto do corpo
							<textarea
								className="border-input bg-background min-h-24 rounded-md border p-2"
								value={element("body")?.content ?? ""}
								onChange={(event) =>
									updateElement("body", {
										content: event.target.value,
									})
								}
							/>
						</label>
					</div>

					<label className="flex flex-col gap-1 text-sm">
						Mensagem de verificação
						<textarea
							className="border-input bg-background min-h-20 rounded-md border p-2"
							value={element("verification")?.message ?? ""}
							onChange={(event) =>
								updateElement("verification", {
									message: event.target.value,
								})
							}
						/>
					</label>

					<div className="flex items-center gap-3">
						<Switch
							checked={element("verification")?.showQr ?? true}
							onCheckedChange={(checked) =>
								updateElement("verification", {
									showQr: checked,
								})
							}
						/>
						<span className="text-sm">Incluir QR Code</span>
					</div>
				</CardContent>
			</Card>

			<div className="flex justify-end gap-2">
				<Button
					disabled={save.isPending}
					onClick={() =>
						save.mutate({
							projectId,
							kind,
							scope,
							layout,
						})
					}
				>
					{save.isPending ? "Salvando…" : "Salvar e publicar"}
				</Button>
			</div>
		</div>
	);
}
