"use client";

import Image from "next/image";
import { useState } from "react";

import { FileUpload } from "@/components/ui/file-upload";

import { processImageFile, type ImagePurpose } from "@/lib/images/optimization";
import {
	describeUpload,
	formatBytes,
	formatDimensions,
	formatExtension,
	formatMime,
	uploadAccept,
} from "@/lib/uploads/rules";
import { usePresignedUpload } from "@/lib/uploads/use-presigned-upload";

interface ImageUploaderProps {
	value?: string;
	onChange: (url: string, meta?: { width: number; height: number }) => void;
	purpose: ImagePurpose;
	projectId: string;
	label: string;
	hint?: string;
	aspect?: string;
	/** Como a imagem é exibida no produto (`cover` recorta, `contain` encaixa). */
	fit?: "cover" | "contain";
	/** Formato da prévia — `circle` espelha os avatares do produto. */
	shape?: "rect" | "circle";
}

function formatFromUrl(url: string): string {
	try {
		const path = new URL(url, "https://placeholder.local").pathname;
		return formatExtension(path) || "Imagem";
	} catch {
		return "Imagem";
	}
}

/**
 * Seletor de arquivo com upload direto ao storage (presigned URL).
 * Otimiza a imagem no cliente, aceita arrastar-e-soltar e mostra
 * progresso, troca e remoção. Substitui todos os inputs de URL de imagem.
 */
export function ImageUploader({
	value,
	onChange,
	purpose,
	projectId,
	label,
	hint,
	aspect = "aspect-video",
	fit = "cover",
	shape = "rect",
}: ImageUploaderProps) {
	const [processing, setProcessing] = useState(false);
	const [local, setLocal] = useState<{
		url: string;
		name: string;
		meta: string;
	} | null>(null);
	const [validationError, setValidationError] = useState<string | null>(null);
	const [uploadError, setUploadError] = useState<string | null>(null);
	const upload = usePresignedUpload();

	const busy = processing || upload.busy;
	const error = validationError ?? uploadError;

	async function handleFiles(files: File[]) {
		const file = files[0];
		if (!file) return;
		setValidationError(null);
		setUploadError(null);
		try {
			setProcessing(true);
			const processed = await processImageFile(file, purpose);
			setProcessing(false);
			const result = await upload.upload({
				purpose,
				projectId,
				blob: processed.blob,
				contentType: processed.contentType,
			});
			if (result.aborted) return;
			if (!result.url) {
				setUploadError(result.error);
				return;
			}
			const meta = [
				formatMime(processed.contentType),
				formatDimensions({
					w: processed.width,
					h: processed.height,
				}),
				formatBytes(processed.blob.size),
			];
			if (file.size > 1024 * 1024 && processed.blob.size < file.size) {
				meta.push(`original ${formatBytes(file.size)}`);
			}
			setLocal({
				url: result.url,
				name: file.name,
				meta: meta.join(" · "),
			});
			onChange(result.url, {
				width: processed.width,
				height: processed.height,
			});
		} catch (error) {
			setUploadError(
				error instanceof Error
					? error.message
					: "Falha ao processar a imagem.",
			);
		} finally {
			setProcessing(false);
		}
	}

	function handleRemove() {
		setLocal(null);
		setValidationError(null);
		setUploadError(null);
		onChange("");
	}

	const current = value
		? {
				name: local?.url === value ? local.name : label,
				meta: local?.url === value ? local.meta : formatFromUrl(value),
				href: value,
				preview: (
					// Prévia de um upload recém-feito: otimizar gastaria uma
					// transformação por arquivo enviado
					<Image
						unoptimized
						src={value}
						alt={label}
						fill
						className={
							fit === "contain"
								? "object-contain"
								: "object-cover"
						}
						sizes="(max-width: 768px) 100vw, 320px"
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
			emptyTitle={
				shape === "circle"
					? "Enviar foto"
					: "Arraste e solte ou escolha uma imagem"
			}
			busy={busy}
			busyLabel={processing ? "Otimizando…" : "Enviando…"}
			progress={upload.progress}
			error={error}
			variant="large"
			shape={shape}
			aspectClassName={aspect}
			replaceLabel="Trocar imagem"
			removeLabel="Remover"
			onFiles={(files) => void handleFiles(files)}
			onRemove={value ? handleRemove : undefined}
			onCancel={upload.busy ? upload.cancel : undefined}
			onError={(message) => setValidationError(message || null)}
		/>
	);
}
