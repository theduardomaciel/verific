"use client";

import { useState } from "react";
import type { ReactNode } from "react";

import { FileText } from "lucide-react";

import type { ClientUploadPurpose } from "@verific/api/uploads";

import { FileUpload } from "@/components/ui/file-upload";

import { compressImageToBudget } from "@/lib/images/optimization";
import {
	describeUpload,
	formatBytes,
	formatDimensions,
	formatMime,
	maxSourceUploadBytes,
	uploadAccept,
} from "@/lib/uploads/rules";
import { usePresignedUpload } from "@/lib/uploads/use-presigned-upload";

export type ArtworkKind = "png" | "jpg" | "pdf" | "svg";

export type ArtworkPurpose = Extract<
	ClientUploadPurpose,
	"certificate-artwork" | "badge-artwork"
>;

export interface ProcessedArtwork {
	blob: Blob;
	contentType: string;
	kind: ArtworkKind;
	pixels: { w: number; h: number } | null;
}

export interface ArtworkUploadResult {
	url: string;
	fileName: string;
	bytes: number;
	kind: ArtworkKind;
	pixels: { w: number; h: number } | null;
}

interface ArtworkUploadProps {
	projectId: string;
	purpose: ArtworkPurpose;
	value: string;
	/** Nome original persistido no layout (mostrado após recarregar). */
	name?: string;
	kind?: ArtworkKind;
	pixels?: { w: number; h: number } | null;
	hint?: ReactNode;
	/** Selo de qualidade calculado pela tela (ex.: baixa resolução). */
	quality?: ReactNode;
	disabled?: boolean;
	processFile?: (file: File) => Promise<ProcessedArtwork | null>;
	onUploaded: (result: ArtworkUploadResult) => void;
	onRemove: () => void;
}

const KIND_MIME: Record<ArtworkKind, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	pdf: "application/pdf",
	svg: "image/svg+xml",
};

function kindFromUrl(url: string): ArtworkKind | null {
	const path = (url.split(/[?#]/)[0] ?? "").toLowerCase();
	if (path.endsWith(".pdf")) return "pdf";
	if (path.endsWith(".svg")) return "svg";
	if (path.endsWith(".jpg") || path.endsWith(".jpeg")) return "jpg";
	if (path.endsWith(".png")) return "png";
	return null;
}

/**
 * Campo de arte para impressão (certificado/crachá). Diferente do
 * `ImageUploader`, não repete a prévia: o editor já mostra a arte no canvas.
 * Exibe uma linha compacta com nome, formato, dimensões e ações.
 */
export function ArtworkUpload({
	projectId,
	purpose,
	value,
	name,
	kind,
	pixels,
	hint,
	quality,
	disabled = false,
	processFile,
	onUploaded,
	onRemove,
}: ArtworkUploadProps) {
	const [processing, setProcessing] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const [warning, setWarning] = useState<string | null>(null);
	const [local, setLocal] = useState<{
		url: string;
		bytes: number;
		name: string;
	} | null>(null);
	const upload = usePresignedUpload();
	const maxBytes = maxSourceUploadBytes(purpose);
	// Margem de segurança: o bucket do storage pode usar 10 MB decimais
	// enquanto a finalidade fala em 10 MiB (e o provedor pode ter um teto
	// global um pouco menor). Comprimir até 95% evita o 413 na origem.
	const budget = maxBytes ? Math.floor(maxBytes * 0.95) : null;
	const busy = processing || upload.busy;
	const currentKind = kind ?? kindFromUrl(value);

	async function handleFiles(files: File[]) {
		const file = files[0];
		if (!file) return;
		setError(null);
		setWarning(null);
		if (maxBytes && file.size > maxBytes * 5) {
			setError(
				`Arquivo com ${formatBytes(file.size)} — muito acima do limite de ${formatBytes(maxBytes)}. Reduza antes de enviar.`,
			);
			return;
		}
		try {
			let processed: ProcessedArtwork | null = null;
			if (processFile) {
				setProcessing(true);
				processed = await processFile(file);
				setProcessing(false);
			}
			let blob = processed?.blob ?? file;
			let contentType =
				processed?.contentType ||
				file.type ||
				"application/octet-stream";
			let kind = processed?.kind ?? kindFromUrl(file.name) ?? "png";
			let pixels = processed?.pixels ?? null;
			const startedAt = blob.size;

			if (budget && blob.size > budget) {
				if (kind !== "png" && kind !== "jpg") {
					setError(
						`${formatMime(KIND_MIME[kind])} com ${formatBytes(blob.size)} — o limite é ${formatBytes(maxBytes ?? budget)}. Reduza o arquivo antes de enviar.`,
					);
					return;
				}
				setProcessing(true);
				setWarning(
					`Arte com ${formatBytes(blob.size)} — acima do limite de ${formatBytes(maxBytes ?? budget)}. Reduzindo automaticamente…`,
				);
				const compressed = await compressImageToBudget(blob, {
					maxBytes: budget,
					mode: "auto",
					minSide: 512,
				});
				setProcessing(false);
				if (!compressed) {
					setWarning(null);
					setError(
						`Não foi possível reduzir a arte para ${formatBytes(budget)}. Envie um arquivo menor.`,
					);
					return;
				}
				blob = compressed.blob;
				contentType = compressed.contentType;
				kind = compressed.contentType === "image/jpeg" ? "jpg" : "png";
				pixels = { w: compressed.width, h: compressed.height };
			}

			let result = await upload.upload({
				purpose,
				projectId,
				blob,
				contentType,
			});
			let retries = 0;
			// Se o storage recusar por tamanho (bucket menor que o teto da
			// finalidade), reduz e tenta de novo em vez de devolver erro.
			while (result.tooLarge && retries < 3) {
				if (kind !== "png" && kind !== "jpg") break;
				const factor = retries === 0 ? 0.8 : 0.5;
				const target = Math.max(
					256 * 1024,
					Math.floor(blob.size * factor),
				);
				setProcessing(true);
				setWarning(
					`O armazenamento recusou ${formatBytes(blob.size)}. Reduzindo para cerca de ${formatBytes(target)} e tentando novamente…`,
				);
				const compressed = await compressImageToBudget(blob, {
					maxBytes: target,
					mode: kind === "jpg" ? "jpeg" : "auto",
					minSide: 384,
				});
				setProcessing(false);
				if (!compressed) break;
				blob = compressed.blob;
				contentType = compressed.contentType;
				kind = compressed.contentType === "image/jpeg" ? "jpg" : "png";
				pixels = { w: compressed.width, h: compressed.height };
				retries += 1;
				result = await upload.upload({
					purpose,
					projectId,
					blob,
					contentType,
				});
			}

			if (result.aborted) return;
			if (!result.url) {
				setWarning(null);
				setError(
					result.tooLarge
						? `O armazenamento recusou o arquivo por tamanho (${formatBytes(blob.size)}). Reduza a arte e tente novamente.`
						: result.error,
				);
				return;
			}
			setLocal({ url: result.url, bytes: blob.size, name: file.name });
			setWarning(
				startedAt > blob.size
					? `Arte reduzida de ${formatBytes(startedAt)} para ${formatBytes(blob.size)} para caber no envio. Confira a qualidade antes de imprimir.`
					: null,
			);
			onUploaded({
				url: result.url,
				fileName: file.name.slice(0, 200),
				bytes: blob.size,
				kind,
				pixels,
			});
		} catch (uploadError) {
			setError(
				uploadError instanceof Error
					? uploadError.message
					: "Falha ao processar a arte.",
			);
		} finally {
			setProcessing(false);
		}
	}

	function handleRemove() {
		setLocal(null);
		setError(null);
		setWarning(null);
		onRemove();
	}

	const meta = value
		? [
				currentKind ? formatMime(KIND_MIME[currentKind]) : null,
				pixels ? formatDimensions(pixels) : null,
				local?.url === value ? formatBytes(local.bytes) : null,
			]
				.filter(Boolean)
				.join(" · ")
		: "";

	const current = value
		? {
				name:
					name ||
					(local?.url === value ? local.name : null) ||
					(currentKind === "pdf" ? "Arte em PDF" : "Arte enviada"),
				meta,
				href: value,
				badge: quality,
				thumbnail:
					currentKind === "pdf" ? (
						<FileText className="text-muted-foreground size-5" />
					) : (
						// oxlint-disable-next-line next/no-img-element -- arte de impressão pode vir de host fora do next/image
						<img
							src={value}
							alt=""
							className="h-full w-full bg-white object-contain"
						/>
					),
			}
		: null;

	return (
		<FileUpload
			value={current}
			accept={uploadAccept(purpose)}
			description={describeUpload(purpose)}
			note={hint}
			emptyTitle="Arraste a arte ou escolha um arquivo"
			disabled={disabled}
			busy={busy}
			busyLabel={processing ? "Processando…" : "Enviando…"}
			progress={upload.progress}
			error={error}
			warning={warning}
			variant="compact"
			replaceLabel="Substituir"
			removeLabel="Remover arte"
			onFiles={(files) => void handleFiles(files)}
			onRemove={value ? handleRemove : undefined}
			onCancel={upload.busy ? upload.cancel : undefined}
			onError={(message) => setError(message || null)}
		/>
	);
}
