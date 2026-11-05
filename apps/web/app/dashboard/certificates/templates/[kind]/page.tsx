"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { toast } from "sonner";

import {
	parseCertificateTemplateLayout,
	type CertificateTemplateElement,
	type CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

import { useDashboard } from "@/components/dashboard/dashboard-context";

import { trpc } from "@/lib/trpc/react";

import { CertificateCanvas } from "./canvas";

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
	const [selectedId, setSelectedId] = useState<string | null>("intro");
	const [dirty, setDirty] = useState(false);
	const save = trpc.saveCertificateTemplate.useMutation({
		onSuccess: async () => {
			setDirty(false);
			await utils.getCertificateTemplate.invalidate();
			toast.success("Modelo salvo e publicado.");
		},
		onError: (error) =>
			toast.error(error.message || "Não foi possível salvar o modelo."),
	});
	const requestUpload = trpc.requestImageUpload.useMutation();
	const sample = trpc.renderCertificateSample.useMutation({
		onSuccess: (result) => {
			const binary = atob(result.base64);
			const bytes = new Uint8Array(binary.length);
			for (let index = 0; index < binary.length; index++) {
				bytes[index] = binary.charCodeAt(index);
			}
			const url = URL.createObjectURL(
				new Blob([bytes], { type: "application/pdf" }),
			);
			const link = document.createElement("a");
			link.href = url;
			link.download = result.fileName;
			link.click();
			URL.revokeObjectURL(url);
		},
		onError: (error) =>
			toast.error(error.message || "Não foi possível gerar a amostra."),
	});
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

	const changeLayout = (next: CertificateTemplateLayout) => {
		setLayout(next);
		setDirty(true);
	};

	const updateElement = (
		id: string,
		patch: Partial<CertificateTemplateElement>,
	) => {
		changeLayout({
			...layout,
			elements: layout.elements.map((item) =>
				item.id === id ? { ...item, ...patch } : item,
			),
		});
	};

	const addElement = (type: CertificateTemplateElement["type"]) => {
		const id = crypto.randomUUID();
		const base: CertificateTemplateElement = {
			id,
			type,
			enabled: true,
			x: 0.1,
			y: 0.1,
			w: 0.35,
			h: 0.1,
			align: "left",
			anchor: "top",
			family: "Poppins",
			fontSizePt: type === "dynamic_field" ? 28 : 14,
			minFontSizePt: type === "dynamic_field" ? 16 : 8,
			weight: type === "dynamic_field" ? 700 : 400,
			color: "#111111",
			maxLines: type === "dynamic_field" ? 2 : 6,
			content:
				type === "text"
					? "Novo texto do certificado"
					: type === "verification"
						? "Para verificar a validade deste certificado, acesse {{verification_url}} e insira o código {{code}}"
						: "",
			field: type === "dynamic_field" ? "participant_name" : undefined,
			message:
				type === "verification"
					? "Para verificar a validade deste certificado, acesse {{verification_url}} e insira o código {{code}}"
					: undefined,
			showQr: type === "verification" ? true : undefined,
			showCode: type === "verification" ? true : undefined,
			qrSizeMm: type === "verification" ? 15 : undefined,
		};
		if (type === "verification") {
			base.x = 0.7;
			base.y = 0.06;
			base.w = 0.25;
			base.h = 0.18;
			base.align = "right";
		}
		changeLayout({ ...layout, elements: [...layout.elements, base] });
		setSelectedId(id);
	};

	const removeElement = (id: string) => {
		changeLayout({
			...layout,
			elements: layout.elements.filter((item) => item.id !== id),
		});
		if (selectedId === id) setSelectedId(null);
	};

	useEffect(() => {
		if (!dirty) return;
		const timer = setTimeout(() => {
			save.mutate({ projectId, kind, scope, layout });
		}, 1200);
		return () => clearTimeout(timer);
	}, [dirty, layout, projectId, kind, scope, save]);

	const selected = selectedId
		? layout.elements.find((item) => item.id === selectedId)
		: null;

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
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Layout</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-3">
					<CertificateCanvas
						layout={layout}
						selectedId={selectedId}
						onSelect={setSelectedId}
						onChange={changeLayout}
					/>
					<div className="flex flex-wrap gap-2">
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => addElement("text")}
						>
							+ Texto
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => addElement("dynamic_field")}
						>
							+ Campo
						</Button>
						<Button
							type="button"
							size="sm"
							variant="outline"
							onClick={() => addElement("verification")}
						>
							+ Verificação
						</Button>
						<span className="text-muted-foreground self-center text-xs">
							{dirty ? "Alterações não salvas…" : "Salvo"}
						</span>
					</div>
				</CardContent>
			</Card>

			<Card>
				<CardHeader>
					<CardTitle>Elementos</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-3">
					<div className="flex flex-wrap gap-2">
						{layout.elements.map((item) => (
							<div
								key={item.id}
								className={
									item.id === selectedId
										? "flex items-center gap-1 rounded-md border border-blue-500 bg-blue-500/10 px-2 py-1 text-sm"
										: "flex items-center gap-1 rounded-md border px-2 py-1 text-sm"
								}
							>
								<button
									type="button"
									onClick={() => setSelectedId(item.id)}
								>
									{item.id}
								</button>
								<button
									type="button"
									className="text-destructive"
									onClick={() => removeElement(item.id)}
									aria-label={`Remover ${item.id}`}
								>
									×
								</button>
							</div>
						))}
					</div>

					{selected ? (
						<div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
							{selected.type === "text" ? (
								<label className="flex flex-col gap-1 text-sm sm:col-span-2">
									Conteúdo
									<textarea
										className="border-input bg-background min-h-20 rounded-md border p-2"
										value={selected.content}
										onChange={(event) =>
											updateElement(selected.id, {
												content: event.target.value,
											})
										}
									/>
								</label>
							) : null}
							{selected.type === "dynamic_field" ? (
								<label className="flex flex-col gap-1 text-sm">
									Campo
									<select
										className="border-input bg-background h-9 rounded-md border px-3"
										value={
											selected.field ?? "participant_name"
										}
										onChange={(event) =>
											updateElement(selected.id, {
												field: event.target.value,
											})
										}
									>
										<option value="participant_name">
											Nome do participante
										</option>
										<option value="event_name">
											Nome do evento
										</option>
										<option value="workload">
											Carga horária
										</option>
										<option value="code">Código</option>
										<option value="verification_url">
											URL de verificação
										</option>
										<option value="activity_title">
											Título da atividade
										</option>
										<option value="role">Função</option>
									</select>
								</label>
							) : null}
							{selected.type === "verification" ? (
								<>
									<label className="flex flex-col gap-1 text-sm sm:col-span-2">
										Mensagem
										<textarea
											className="border-input bg-background min-h-20 rounded-md border p-2"
											value={selected.message ?? ""}
											onChange={(event) =>
												updateElement(selected.id, {
													message: event.target.value,
												})
											}
										/>
									</label>
									<label className="flex items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={selected.showQr ?? true}
											onChange={(event) =>
												updateElement(selected.id, {
													showQr: event.target
														.checked,
												})
											}
										/>
										QR Code
									</label>
									<label className="flex items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={selected.showCode ?? true}
											onChange={(event) =>
												updateElement(selected.id, {
													showCode:
														event.target.checked,
												})
											}
										/>
										Código impresso
									</label>
									<label className="flex flex-col gap-1 text-sm">
										QR (mm)
										<input
											type="number"
											min={10}
											max={80}
											className="border-input bg-background h-9 rounded-md border px-3"
											value={selected.qrSizeMm ?? 15}
											onChange={(event) =>
												updateElement(selected.id, {
													qrSizeMm: Number(
														event.target.value,
													),
												})
											}
										/>
									</label>
								</>
							) : null}
							<label className="flex flex-col gap-1 text-sm">
								Tamanho (pt)
								<input
									type="number"
									min={4}
									max={144}
									className="border-input bg-background h-9 rounded-md border px-3"
									value={selected.fontSizePt}
									onChange={(event) =>
										updateElement(selected.id, {
											fontSizePt: Number(
												event.target.value,
											),
										})
									}
								/>
							</label>
							<label className="flex flex-col gap-1 text-sm">
								Tamanho mínimo (pt)
								<input
									type="number"
									min={4}
									max={144}
									className="border-input bg-background h-9 rounded-md border px-3"
									value={selected.minFontSizePt}
									onChange={(event) =>
										updateElement(selected.id, {
											minFontSizePt: Number(
												event.target.value,
											),
										})
									}
								/>
							</label>
							<label className="flex flex-col gap-1 text-sm">
								Peso
								<select
									className="border-input bg-background h-9 rounded-md border px-3"
									value={selected.weight}
									onChange={(event) =>
										updateElement(selected.id, {
											weight: Number(event.target.value),
										})
									}
								>
									<option value={300}>Light</option>
									<option value={400}>Regular</option>
									<option value={700}>Bold</option>
								</select>
							</label>
							<label className="flex flex-col gap-1 text-sm">
								Cor
								<input
									type="color"
									className="h-9 w-full rounded-md border"
									value={selected.color}
									onChange={(event) =>
										updateElement(selected.id, {
											color: event.target.value,
										})
									}
								/>
							</label>
							<label className="flex flex-col gap-1 text-sm">
								Alinhamento
								<select
									className="border-input bg-background h-9 rounded-md border px-3"
									value={selected.align}
									onChange={(event) =>
										updateElement(selected.id, {
											align: event.target.value as
												| "left"
												| "center"
												| "right",
										})
									}
								>
									<option value="left">Esquerda</option>
									<option value="center">Centro</option>
									<option value="right">Direita</option>
								</select>
							</label>
							<label className="flex flex-col gap-1 text-sm">
								Âncora vertical
								<select
									className="border-input bg-background h-9 rounded-md border px-3"
									value={selected.anchor}
									onChange={(event) =>
										updateElement(selected.id, {
											anchor: event.target.value as
												| "top"
												| "bottom",
										})
									}
								>
									<option value="top">Topo</option>
									<option value="bottom">Base</option>
								</select>
							</label>
						</div>
					) : (
						<p className="text-muted-foreground text-sm">
							Selecione um elemento no canvas para editar.
						</p>
					)}
				</CardContent>
			</Card>

			<div className="flex justify-end gap-2">
				<Button
					variant="outline"
					disabled={sample.isPending}
					onClick={() =>
						sample.mutate({
							projectId,
							kind,
							scope,
							layout,
						})
					}
				>
					{sample.isPending ? "Gerando…" : "Gerar amostra"}
				</Button>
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
