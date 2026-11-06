"use client";

import { useRef, useState } from "react";

import type { ClientUploadPurpose } from "@verific/api/uploads";

import { trpc } from "@/lib/trpc/react";

import { isPayloadTooLarge } from "./upload-error";

export type UploadStatus = "idle" | "requesting" | "uploading" | "success";

export interface UploadInput {
	purpose: ClientUploadPurpose;
	projectId: string;
	blob: Blob;
	contentType: string;
}

export interface UploadResult {
	url: string | null;
	error: string | null;
	aborted: boolean;
	/** Status HTTP do PUT, quando houve resposta. */
	status: number | null;
	/** O storage recusou o arquivo por tamanho (HTTP 413/EntityTooLarge). */
	tooLarge: boolean;
}

class UploadHttpError extends Error {
	readonly status: number;
	readonly tooLarge: boolean;

	constructor(status: number, message: string, tooLarge: boolean) {
		super(message);
		this.name = "UploadHttpError";
		this.status = status;
		this.tooLarge = tooLarge;
	}
}

function errorMessage(error: unknown): string {
	if (error instanceof Error && error.message) return error.message;
	return "Falha no envio. Tente novamente.";
}

/**
 * Upload direto ao storage via URL pré-assinada, com progresso e
 * cancelamento. Centraliza o fluxo antes repetido em cada tela.
 */
export function usePresignedUpload() {
	const requestUpload = trpc.requestImageUpload.useMutation();
	const [status, setStatus] = useState<UploadStatus>("idle");
	const [progress, setProgress] = useState(0);
	const xhrRef = useRef<XMLHttpRequest | null>(null);

	const reset = () => {
		setStatus("idle");
		setProgress(0);
	};

	async function upload(input: UploadInput): Promise<UploadResult> {
		setStatus("requesting");
		setProgress(0);
		try {
			const { uploadUrl, publicUrl } = await requestUpload.mutateAsync({
				purpose: input.purpose,
				projectId: input.projectId,
				contentType: input.contentType,
				contentLength: input.blob.size,
			});
			setStatus("uploading");
			await new Promise<void>((resolve, reject) => {
				const request = new XMLHttpRequest();
				xhrRef.current = request;
				request.open("PUT", uploadUrl);
				request.setRequestHeader("Content-Type", input.contentType);
				request.upload.onprogress = (event) => {
					if (event.lengthComputable && event.total > 0) {
						setProgress(
							Math.round((event.loaded / event.total) * 100),
						);
					}
				};
				request.onload = () => {
					if (request.status >= 200 && request.status < 300) {
						resolve();
						return;
					}
					let body = "";
					try {
						body = request.responseText;
					} catch {
						body = "";
					}
					const tooLarge = isPayloadTooLarge(request.status, body);
					reject(
						new UploadHttpError(
							request.status,
							tooLarge
								? "O arquivo excede o limite de tamanho do armazenamento."
								: `Falha no envio (HTTP ${request.status}).`,
							tooLarge,
						),
					);
				};
				request.onerror = () =>
					reject(new Error("Falha de rede ao enviar o arquivo."));
				request.onabort = () =>
					reject(new DOMException("Envio cancelado.", "AbortError"));
				request.send(input.blob);
			});
			setStatus("success");
			setProgress(100);
			return {
				url: publicUrl,
				error: null,
				aborted: false,
				status: 200,
				tooLarge: false,
			};
		} catch (error) {
			if (error instanceof DOMException && error.name === "AbortError") {
				reset();
				return {
					url: null,
					error: null,
					aborted: true,
					status: null,
					tooLarge: false,
				};
			}
			reset();
			if (error instanceof UploadHttpError) {
				return {
					url: null,
					error: error.message,
					aborted: false,
					status: error.status,
					tooLarge: error.tooLarge,
				};
			}
			return {
				url: null,
				error: errorMessage(error),
				aborted: false,
				status: null,
				tooLarge: false,
			};
		} finally {
			xhrRef.current = null;
		}
	}

	function cancel() {
		xhrRef.current?.abort();
	}

	return {
		upload,
		cancel,
		reset,
		status,
		progress: status === "uploading" ? progress : null,
		busy: status === "requesting" || status === "uploading",
	};
}
