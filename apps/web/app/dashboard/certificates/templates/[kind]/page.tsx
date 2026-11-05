"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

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
import { certificateWarnings } from "@/components/template-editor/certificate-warnings";
import { EditorToolbar } from "@/components/template-editor/toolbar";
import { useAutosave } from "@/components/template-editor/use-autosave";
import { useHistoryDraft } from "@/components/template-editor/use-history-draft";
import { trpc } from "@/lib/trpc/react";

import { CertificateCanvas } from "./canvas";

type Kind = "participant" | "monitor" | "speaker";

function isKind(value: string): value is Kind {
	return (
		value === "participant" || value === "monitor" || value === "speaker"
	);
}

const KIND_LABEL: Record<Kind, string> = {
	participant: "Participação",
	monitor: "Monitoria",
	speaker: "Palestra",
};

const BUILTIN_FIELDS = [
	{ key: "participant_name", label: "Nome do participante" },
	{ key: "event_name", label: "Nome do evento" },
	{ key: "workload", label: "Carga horária" },
	{ key: "date_range", label: "Período do evento" },
	{ key: "issue_date", label: "Data de emissão" },
	{ key: "code", label: "Código" },
	{ key: "verification_url", label: "URL de verificação" },
	{ key: "activity_title", label: "Título da atividade" },
	{ key: "activity_type", label: "Tipo da atividade" },
	{ key: "activity_date", label: "Data da atividade" },
	{ key: "role", label: "Função" },
	{ key: "institution", label: "Instituição" },
	{ key: "edition", label: "Edição" },
	{ key: "acronym", label: "Sigla" },
	{ key: "modality", label: "Modalidade" },
	{ key: "do_da", label: "do/da (gênero da atividade)" },
	{ key: "no_na", label: "no/na (gênero da atividade)" },
	{ key: "realizado", label: "realizado/realizada" },
];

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
			ready={query.data.template?.ready ?? false}
			onScopeChange={setScope}
		/>
	);
}

function TemplateForm({
	projectId,
	kind,
	scope,
	initial,
	ready,
	onScopeChange,
}: {
	projectId: string;
	kind: Kind;
	scope: "event" | "activity";
	initial: CertificateTemplateLayout;
	ready: boolean;
	onScopeChange: (scope: "event" | "activity") => void;
}) {
	const utils = trpc.useUtils();
	const history = useHistoryDraft<CertificateTemplateLayout>(initial);
	const { draft: layout, patch } = history;
	const [selectedId, setSelectedId] = useState<string | null>(
		layout.elements[0]?.id ?? null,
	);
	const [dirty, setDirty] = useState(false);
	const [showGrid, setShowGrid] = useState(true);

	const fieldOptions = trpc.getCertificateFieldOptions.useQuery({
		projectId,
	});
	const signatures = trpc.listSignatures.useQuery({ projectId });

	const saveMutation = trpc.saveCertificateTemplate.useMutation();
	const requestUpload = trpc.requestImageUpload.useMutation();
	const signatureUpload = trpc.requestImageUpload.useMutation();

	const doSave = async () => {
		await saveMutation.mutateAsync({
			projectId,
			kind,
			scope,
			layout: history.draft,
		});
		setDirty(false);
		await utils.getCertificateTemplate.invalidate();
	};

	const autosaveStatus = useAutosave({
		dirty,
		delayMs: 1200,
		onSave: doSave,
		onSuccess: () => toast.success("Modelo salvo.", { id: "cert-save" }),
		onError: (error) =>
			toast.error(error.message || "Falha ao salvar.", {
				id: "cert-save",
			}),
	});

	const sample = trpc.renderCertificateSample.useMutation({
		onSuccess: downloadSample,
		onError: (error) =>
			toast.error(error.message || "Não foi possível gerar a amostra."),
	});

	const [uploading, setUploading] = useState(false);
	const [signatureName, setSignatureName] = useState("");
	const [signatureTitle, setSignatureTitle] = useState("");
	const createSignature = trpc.createSignature.useMutation({
		onSuccess: async () => {
			setSignatureName("");
			setSignatureTitle("");
			await utils.listSignatures.invalidate();
			toast.success("Assinatura salva na biblioteca.");
		},
		onError: (error) => toast.error(error.message),
	});

	// Carrega Poppins na prévia para o canvas usar a mesma métrica do PDF.
	useEffect(() => {
		const families = new Set<string>();
		for (const element of layout.elements) {
			if (element.enabled) families.add(element.family || "Poppins");
		}
		for (const family of families) {
			for (const weight of [300, 400, 700]) {
				const face = new FontFace(
					family,
					`url(/api/badge-fonts/file?family=${encodeURIComponent(family)}&weight=${weight})`,
					{ weight: String(weight) },
				);
				void face
					.load()
					.then((loaded) => document.fonts.add(loaded))
					.catch(() => null);
			}
		}
	}, [layout.elements]);

	const warnings = useMemo(
		() => certificateWarnings({ layout }),
		[layout],
	);
	const hasVerification = useMemo(
		() =>
			layout.elements.some(
				(element) => element.type === "verification" && element.enabled,
			),
		[layout],
	);

	const markDirty = (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory = true,
	) => {
		patch(fn, pushHistory);
		setDirty(true);
	};

	const updateElement = (
		id: string,
		elementPatch: Partial<CertificateTemplateElement>,
		pushHistory = true,
	) => {
		markDirty((draft) => {
			const target = draft.elements.find((item) => item.id === id);
			if (target) Object.assign(target, elementPatch);
		}, pushHistory);
	};

	const addElement = (type: CertificateTemplateElement["type"]) => {
		const id = crypto.randomUUID();
		const base: CertificateTemplateElement = {
			id,
			type,
			enabled: true,
			x: 0.1,
			y: 0.1,
			w: type === "image" ? 0.25 : 0.35,
			h: type === "image" ? 0.12 : 0.1,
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
					? "Novo texto do certificado — use {{participant_name}} e **{{workload}}**"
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
		markDirty((draft) => {
			draft.elements.push(base);
		});
		setSelectedId(id);
	};

	const addSignatureElement = (signature: {
		id: string;
		imageUrl: string;
		name: string;
	}) => {
		const id = crypto.randomUUID();
		markDirty((draft) => {
			draft.elements.push({
				id,
				type: "image",
				enabled: true,
				x: 0.1,
				y: 0.75,
				w: 0.25,
				h: 0.12,
				align: "left",
				anchor: "top",
				family: "Poppins",
				fontSizePt: 12,
				minFontSizePt: 8,
				weight: 400,
				color: "#111111",
				maxLines: 1,
				content: "",
				imageUrl: signature.imageUrl,
				signatureId: signature.id,
			});
		});
		setSelectedId(id);
		toast.success(`Assinatura de ${signature.name} inserida.`);
	};

	const removeElement = (id: string) => {
		markDirty((draft) => {
			draft.elements = draft.elements.filter((item) => item.id !== id);
		});
		if (selectedId === id) setSelectedId(null);
	};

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
				purpose: "certificate-artwork",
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
			markDirty((draft) => {
				draft.artworkUrl = publicUrl;
			});
			toast.success("Arte enviada. Otimização aplicada ao salvar.");
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Falha no upload.",
			);
		} finally {
			setUploading(false);
		}
	}

	async function uploadSignatureImage(file: File | undefined) {
		if (!file) return null;
		if (file.type !== "image/png") {
			toast.error("Assinatura deve ser PNG com fundo transparente.");
			return null;
		}
		const { uploadUrl, publicUrl } = await signatureUpload.mutateAsync({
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
		if (!response.ok) throw new Error(`Upload falhou (${response.status}).`);
		return publicUrl;
	}

	async function duplicateFrom(
		sourceKind: Kind,
		sourceScope: "event" | "activity",
	) {
		try {
			const data = await utils.getCertificateTemplate.fetch({
				projectId,
				kind: sourceKind,
				scope: sourceScope,
			});
			const source = parseCertificateTemplateLayout(data.layout);
			markDirty((draft) => {
				draft.elements = source.elements;
				if (source.artworkUrl) draft.artworkUrl = source.artworkUrl;
				if (source.artworkPixels)
					draft.artworkPixels = source.artworkPixels;
			});
			toast.success(
				`Modelo copiado de ${KIND_LABEL[sourceKind]} (${sourceScope === "event" ? "evento" : "atividade"}).`,
			);
		} catch {
			toast.error("Não foi possível copiar o modelo.");
		}
	}

	const selected = selectedId
		? layout.elements.find((item) => item.id === selectedId)
		: null;

	const allFields = useMemo(() => {
		const custom = (fieldOptions.data?.fields ?? []).map((field) => ({
			key: `form:${field.key}`,
			label: `${field.label} (formulário)`,
		}));
		return [...BUILTIN_FIELDS, ...custom];
	}, [fieldOptions.data]);

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<EditorToolbar
				canUndo={history.canUndo}
				canRedo={history.canRedo}
				onUndo={() => {
					history.undo();
					setDirty(true);
				}}
				onRedo={() => {
					history.redo();
					setDirty(true);
				}}
				onReset={() => {
					history.reset(initial);
					setDirty(true);
				}}
				onSave={() => void doSave()}
				saving={saveMutation.isPending}
				autosaveStatus={autosaveStatus}
			/>

			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">
						Modelo de certificado
					</h1>
					<p className="text-muted-foreground text-sm">
						{KIND_LABEL[kind]} ·{" "}
						{scope === "event" ? "evento inteiro" : "por atividade"}{" "}
						· {ready ? "pronto" : "rascunho"}
						{!hasVerification ? " · sem verificação" : ""}
					</p>
				</div>
				<Link
					className="text-primary text-sm underline"
					href="/dashboard/certificates"
				>
					Voltar para certificados
				</Link>
			</div>

			{warnings.length > 0 ? (
				<Card className="border-amber-500/40">
					<CardHeader>
						<CardTitle className="text-sm">
							Avisos do modelo
						</CardTitle>
					</CardHeader>
					<CardContent>
						<ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
							{warnings.map((warning) => (
								<li key={warning}>{warning}</li>
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}

			<div className="grid gap-6 lg:grid-cols-[1fr_380px]">
				<div className="flex min-w-0 flex-col gap-4">
					<Card>
						<CardHeader>
							<CardTitle>Configuração</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-4">
							<div className="grid gap-3 sm:grid-cols-2">
								<label className="flex max-w-xs flex-col gap-1 text-sm">
									Escopo
									<select
										className="border-input bg-background h-9 rounded-md border px-3"
										value={scope}
										onChange={(event) =>
											onScopeChange(
												event.target.value as
													| "event"
													| "activity",
											)
										}
									>
										<option value="event">
											Evento inteiro
										</option>
										<option value="activity">
											Por atividade
										</option>
									</select>
								</label>
								<label className="flex max-w-xs flex-col gap-1 text-sm">
									Copiar de outro modelo
									<select
										className="border-input bg-background h-9 rounded-md border px-3"
										defaultValue=""
										onChange={(event) => {
											const value = event.target.value;
											if (!value) return;
											const [sourceKind, sourceScope] =
												value.split(":") as [
													Kind,
													"event" | "activity",
												];
											void duplicateFrom(
												sourceKind,
												sourceScope,
											);
											event.target.value = "";
										}}
									>
										<option value="">
											Duplicar de…
										</option>
										{(["participant", "monitor", "speaker"] as Kind[])
											.flatMap((sourceKind) =>
												(["event", "activity"] as const).map(
													(sourceScope) => ({
														sourceKind,
														sourceScope,
													}),
												),
											)
											.filter(
												(option) =>
													option.sourceKind !== kind ||
													option.sourceScope !== scope,
											)
											.map((option) => (
												<option
													key={`${option.sourceKind}:${option.sourceScope}`}
													value={`${option.sourceKind}:${option.sourceScope}`}
												>
													{KIND_LABEL[option.sourceKind]} ·{" "}
													{option.sourceScope === "event"
														? "evento"
														: "atividade"}
												</option>
											))}
									</select>
								</label>
							</div>

							<div className="flex flex-col gap-2">
								<Label>Arte de fundo</Label>
								<input
									type="file"
									accept="image/png,image/jpeg,application/pdf"
									disabled={uploading}
									onChange={(event) => {
										void uploadArtwork(
											event.target.files?.[0],
										);
										event.target.value = "";
									}}
									className="text-sm"
								/>
								<p className="text-muted-foreground text-xs">
									Ideal 3508 × 2480 px (300 dpi, A4
									paisagem). A arte pode conter título,
									linhas e assinaturas; o app sobrepõe nome,
									textos e verificação. PNG/JPG viram JPEG
									otimizado ao salvar; PDF é mantido como
									está.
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
							<CardTitle className="flex flex-wrap items-center gap-3 text-base">
								Layout
								<label className="text-muted-foreground flex items-center gap-2 text-xs font-normal">
									<input
										type="checkbox"
										checked={showGrid}
										onChange={(event) =>
											setShowGrid(event.target.checked)
										}
									/>
									Grade
								</label>
							</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							<CertificateCanvas
								layout={layout}
								selectedId={selectedId}
								onSelect={setSelectedId}
								onPatch={(fn, pushHistory) => {
									patch(fn, pushHistory ?? false);
									setDirty(true);
								}}
								showGrid={showGrid}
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
									onClick={() => addElement("image")}
								>
									+ Imagem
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
									Arraste para mover · alças para
									redimensionar · setas movem (Shift = passo
									maior)
								</span>
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle>Biblioteca de assinaturas</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							<div className="grid gap-2 sm:grid-cols-3">
								<input
									className="border-input bg-background h-9 rounded-md border px-3 text-sm"
									placeholder="Nome (ex.: Profa. Ana)"
									value={signatureName}
									onChange={(event) =>
										setSignatureName(event.target.value)
									}
								/>
								<input
									className="border-input bg-background h-9 rounded-md border px-3 text-sm"
									placeholder="Cargo (ex.: Coordenação)"
									value={signatureTitle}
									onChange={(event) =>
										setSignatureTitle(event.target.value)
									}
								/>
								<label className="flex items-center gap-2 text-sm">
									<input
										type="file"
										accept="image/png"
										className="text-xs"
										onChange={(event) => {
											const file =
												event.target.files?.[0];
											if (!file || !signatureName.trim()) {
												toast.error(
													"Informe o nome antes de enviar o PNG.",
												);
												return;
											}
											void uploadSignatureImage(file)
												.then((publicUrl) => {
													if (!publicUrl) return;
													createSignature.mutate({
														projectId,
														name: signatureName.trim(),
														title:
															signatureTitle.trim() ||
															undefined,
														imageUrl: publicUrl,
													});
												})
												.catch((error) =>
													toast.error(
														error instanceof Error
															? error.message
															: "Falha no upload.",
													),
												);
											event.target.value = "";
										}}
									/>
								</label>
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{(signatures.data ?? []).map((signature) => (
									<div
										key={signature.id}
										className="flex items-center gap-2 rounded-md border p-2"
									>
										{/* oxlint-disable-next-line next/no-img-element -- assinatura hospedada fora do next/image */}
										<img
											src={signature.imageUrl}
											alt={signature.name}
											className="h-10 w-24 bg-white object-contain"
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
											variant="outline"
											onClick={() =>
												addSignatureElement(signature)
											}
										>
											Inserir
										</Button>
									</div>
								))}
								{(signatures.data ?? []).length === 0 ? (
									<p className="text-muted-foreground text-sm">
										Nenhuma assinatura. Envie um PNG com
										fundo transparente.
									</p>
								) : null}
							</div>
						</CardContent>
					</Card>
				</div>

				<aside className="flex flex-col gap-4 lg:sticky lg:top-14 lg:max-h-[calc(100svh-4.5rem)] lg:overflow-y-auto lg:pr-1">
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
											{item.type === "dynamic_field"
												? `campo:${item.field ?? "?"}`
												: item.type === "image"
													? item.signatureId
														? "assinatura"
														: "imagem"
													: item.id}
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
								<ElementPanel
									element={selected}
									allFields={allFields}
									onChange={(elementPatch) =>
										updateElement(selected.id, elementPatch)
									}
								/>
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
							disabled={saveMutation.isPending}
							onClick={() => void doSave()}
						>
							{saveMutation.isPending
								? "Salvando…"
								: hasVerification
									? "Salvar e publicar"
									: "Salvar rascunho"}
						</Button>
					</div>
					{!hasVerification ? (
						<p className="text-muted-foreground text-xs">
							Sem bloco de verificação o modelo fica como
							rascunho e não pode ser usado na emissão.
						</p>
					) : null}
				</aside>
			</div>
		</div>
	);
}

function downloadSample(result: { base64: string; fileName: string }) {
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
}

function ElementPanel({
	element,
	allFields,
	onChange,
}: {
	element: CertificateTemplateElement;
	allFields: { key: string; label: string }[];
	onChange: (patch: Partial<CertificateTemplateElement>) => void;
}) {
	return (
		<div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
			{element.type === "text" ? (
				<label className="flex flex-col gap-1 text-sm sm:col-span-2">
					Conteúdo (placeholders {"{{...}}"} e {"**negrito**"})
					<textarea
						className="border-input bg-background min-h-20 rounded-md border p-2"
						value={element.content}
						onChange={(event) =>
							onChange({ content: event.target.value })
						}
					/>
				</label>
			) : null}
			{element.type === "dynamic_field" ? (
				<label className="flex flex-col gap-1 text-sm">
					Campo
					<select
						className="border-input bg-background h-9 rounded-md border px-3"
						value={element.field ?? "participant_name"}
						onChange={(event) =>
							onChange({ field: event.target.value })
						}
					>
						{allFields.map((field) => (
							<option key={field.key} value={field.key}>
								{field.label}
							</option>
						))}
					</select>
				</label>
			) : null}
			{element.type === "image" ? (
				<label className="flex flex-col gap-1 text-sm sm:col-span-2">
					URL da imagem
					<input
						className="border-input bg-background h-9 rounded-md border px-3"
						value={element.imageUrl ?? ""}
						onChange={(event) =>
							onChange({ imageUrl: event.target.value })
						}
					/>
				</label>
			) : null}
			{element.type === "verification" ? (
				<>
					<label className="flex flex-col gap-1 text-sm sm:col-span-2">
						Mensagem
						<textarea
							className="border-input bg-background min-h-20 rounded-md border p-2"
							value={element.message ?? ""}
							onChange={(event) =>
								onChange({ message: event.target.value })
							}
						/>
					</label>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={element.showQr ?? true}
							onChange={(event) =>
								onChange({ showQr: event.target.checked })
							}
						/>
						QR Code
					</label>
					<label className="flex items-center gap-2 text-sm">
						<input
							type="checkbox"
							checked={element.showCode ?? true}
							onChange={(event) =>
								onChange({ showCode: event.target.checked })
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
							value={element.qrSizeMm ?? 15}
							onChange={(event) =>
								onChange({
									qrSizeMm: Number(event.target.value),
								})
							}
						/>
					</label>
				</>
			) : null}
			{element.type !== "image" ? (
				<>
					<label className="flex flex-col gap-1 text-sm">
						Tamanho (pt)
						<input
							type="number"
							min={4}
							max={144}
							className="border-input bg-background h-9 rounded-md border px-3"
							value={element.fontSizePt}
							onChange={(event) =>
								onChange({
									fontSizePt: Number(event.target.value),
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
							value={element.minFontSizePt}
							onChange={(event) =>
								onChange({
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
							value={element.weight}
							onChange={(event) =>
								onChange({
									weight: Number(event.target.value),
								})
							}
						>
							<option value={300}>Light</option>
							<option value={400}>Regular</option>
							<option value={500}>Medium</option>
							<option value={700}>Bold</option>
						</select>
					</label>
					<label className="flex flex-col gap-1 text-sm">
						Fonte
						<input
							className="border-input bg-background h-9 rounded-md border px-3"
							value={element.family}
							onChange={(event) =>
								onChange({ family: event.target.value })
							}
						/>
					</label>
					<label className="flex flex-col gap-1 text-sm">
						Cor
						<input
							type="color"
							className="h-9 w-full rounded-md border"
							value={element.color}
							onChange={(event) =>
								onChange({ color: event.target.value })
							}
						/>
					</label>
					<label className="flex flex-col gap-1 text-sm">
						Alinhamento
						<select
							className="border-input bg-background h-9 rounded-md border px-3"
							value={element.align}
							onChange={(event) =>
								onChange({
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
							value={element.anchor}
							onChange={(event) =>
								onChange({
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
					<label className="flex flex-col gap-1 text-sm">
						Máx. linhas
						<input
							type="number"
							min={1}
							max={20}
							className="border-input bg-background h-9 rounded-md border px-3"
							value={element.maxLines}
							onChange={(event) =>
								onChange({
									maxLines: Number(event.target.value),
								})
							}
						/>
					</label>
				</>
			) : null}
		</div>
	);
}
