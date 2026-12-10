"use client";

import { IMAGE_PURPOSES, type UploadContentType } from "@verific/api/uploads";

/** Finalidades otimizadas (redimensionadas e recodificadas no cliente). */
export type ImagePurpose =
	| "event-logo"
	| "event-logo-wide"
	| "event-cover"
	| "event-thumbnail"
	| "speaker"
	| "activity-banner";

/** Estrutura do arquivo otimizado entregue ao upload. */
export interface ProcessedImage {
	blob: Blob;
	width: number;
	height: number;
	contentType: UploadContentType;
}

function configFor(purpose: ImagePurpose) {
	const config = IMAGE_PURPOSES[purpose];
	if (config.kind !== "optimized") {
		throw new Error("Finalidade de imagem inválida.");
	}
	return config;
}

const WEBP_QUALITY = 0.82;

/**
 * Acima deste tamanho o PNG do logo deixa de valer a pena: cai para WebP
 * (com aviso no console). Os logos são arte chapada pequena, então 400KB
 * cobre a esmagadora maioria dos casos.
 */
const PNG_MAX_BYTES = 400 * 1024;

function fit(w: number, h: number, maxW: number, maxH: number) {
	const scale = Math.min(1, maxW / w, maxH / h);
	return {
		w: Math.max(1, Math.round(w * scale)),
		h: Math.max(1, Math.round(h * scale)),
	};
}

async function fileToBitmap(file: File | Blob): Promise<ImageBitmap> {
	if ("createImageBitmap" in window) {
		return createImageBitmap(file);
	}
	const url = URL.createObjectURL(file);
	try {
		const img = new Image();
		img.decoding = "async";
		img.src = url;
		await img.decode();
		const canvas = document.createElement("canvas");
		canvas.width = img.naturalWidth;
		canvas.height = img.naturalHeight;
		const ctx = canvas.getContext("2d")!;
		ctx.drawImage(img, 0, 0);
		return createImageBitmap(canvas);
	} finally {
		URL.revokeObjectURL(url);
	}
}

function canvasToBlob(
	canvas: HTMLCanvasElement,
	type: EncodedImageType,
	quality?: number,
): Promise<Blob> {
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) =>
				blob
					? resolve(blob)
					: reject(new Error("Falha ao converter imagem.")),
			type,
			quality,
		);
	});
}

export type EncodedImageType = "image/png" | "image/jpeg" | "image/webp";

export interface EncodedImage<T extends EncodedImageType = EncodedImageType> {
	blob: Blob;
	width: number;
	height: number;
	contentType: T;
}

const BUDGET_QUALITIES = [0.9, 0.82, 0.72, 0.62, 0.52, 0.42, 0.32, 0.25];
const BUDGET_SCALE_STEP = 0.82;
const BUDGET_MAX_STEPS = 10;

/**
 * Codifica um canvas tentando caber num teto de bytes. Para PNG só há
 * redução de dimensões; para WebP/JPEG percorre qualidades e, se ainda
 * passar, reduz a escala e repete. Retorna `null` se não houver como caber.
 */
export async function encodeCanvasUnderBudget<T extends EncodedImageType>(
	source: HTMLCanvasElement,
	input: {
		maxBytes: number;
		types: readonly T[];
		qualities?: readonly number[];
		minSide?: number;
	},
): Promise<EncodedImage<T> | null> {
	const qualities = input.qualities ?? BUDGET_QUALITIES;
	const minSide = input.minSide ?? 64;
	let scale = 1;

	for (let step = 0; step < BUDGET_MAX_STEPS; step += 1) {
		const width = Math.max(1, Math.round(source.width * scale));
		const height = Math.max(1, Math.round(source.height * scale));
		if (Math.min(width, height) < minSide) break;

		let canvas = source;
		if (scale !== 1) {
			const scaled = document.createElement("canvas");
			scaled.width = width;
			scaled.height = height;
			const ctx = scaled.getContext("2d");
			if (!ctx) break;
			ctx.imageSmoothingQuality = "high";
			ctx.drawImage(source, 0, 0, width, height);
			canvas = scaled;
		}

		for (const type of input.types) {
			if (type === "image/png") {
				const blob = await canvasToBlob(canvas, "image/png");
				if (blob.size <= input.maxBytes) {
					return { blob, width, height, contentType: type };
				}
				continue;
			}
			for (const quality of qualities) {
				const blob = await canvasToBlob(canvas, type, quality);
				if (blob.size <= input.maxBytes) {
					return { blob, width, height, contentType: type };
				}
			}
		}

		scale *= BUDGET_SCALE_STEP;
	}

	return null;
}

async function bitmapHasAlpha(bitmap: ImageBitmap): Promise<boolean> {
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.min(64, bitmap.width));
	canvas.height = Math.max(1, Math.min(64, bitmap.height));
	const ctx = canvas.getContext("2d", { willReadFrequently: true });
	if (!ctx) return true;
	ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
	const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
	for (let index = 3; index < data.length; index += 4) {
		if ((data[index] ?? 255) < 250) return true;
	}
	return false;
}

/**
 * Reduz uma imagem (PNG/JPEG) para caber num teto de bytes.
 * `auto` preserva a transparência de PNGs; imagens opacas viram JPEG.
 */
export async function compressImageToBudget(
	source: File | Blob,
	input: {
		maxBytes: number;
		mode: "png" | "jpeg" | "auto";
		minSide?: number;
	},
): Promise<EncodedImage<"image/png" | "image/jpeg"> | null> {
	const bitmap = await fileToBitmap(source);
	try {
		const canvas = document.createElement("canvas");
		canvas.width = bitmap.width;
		canvas.height = bitmap.height;
		const ctx = canvas.getContext("2d");
		if (!ctx) return null;
		ctx.imageSmoothingQuality = "high";
		ctx.drawImage(bitmap, 0, 0);

		let types: ("image/png" | "image/jpeg")[];
		if (input.mode === "png") {
			types = ["image/png"];
		} else if (input.mode === "jpeg") {
			types = ["image/jpeg"];
		} else if (source.type === "image/png") {
			types = (await bitmapHasAlpha(bitmap))
				? ["image/png"]
				: ["image/jpeg", "image/png"];
		} else {
			types = ["image/jpeg"];
		}

		return await encodeCanvasUnderBudget(canvas, {
			maxBytes: input.maxBytes,
			types,
			minSide: input.minSide ?? 256,
		});
	} finally {
		bitmap.close?.();
	}
}

/**
 * Codifica o canvas como PNG. Se o arquivo passar do teto (raro, típico de
 * arte com degradê/foto), cai para WebP e avisa — o logo perde a garantia de
 * e-mail, mas mantém o upload possível.
 */
async function encodePngOrFallback(
	canvas: HTMLCanvasElement,
): Promise<{ blob: Blob; contentType: ProcessedImage["contentType"] }> {
	const png = await canvasToBlob(canvas, "image/png");
	if (png.size <= PNG_MAX_BYTES) {
		return { blob: png, contentType: "image/png" };
	}
	console.warn(
		`[images] PNG excedeu ${Math.round(PNG_MAX_BYTES / 1024)}KB (${Math.round(png.size / 1024)}KB); usando WebP.`,
	);
	const webp = await canvasToBlob(canvas, "image/webp", WEBP_QUALITY);
	return { blob: webp, contentType: "image/webp" };
}

/**
 * Otimização client-side: redimensiona para o máximo da finalidade,
 * rasteriza SVG (vetores viram bitmap, sem risco de XSS),
 * remove metadados (canvas não preserva EXIF) e codifica. As finalidades de
 * logo saem em PNG; as demais em WebP. Finalidades quadradas
 * (`event-logo`) são centralizadas num canvas 1:1 transparente.
 */
export async function processImageFile(
	file: File,
	purpose: ImagePurpose,
): Promise<ProcessedImage> {
	if (!file.type.startsWith("image/")) {
		throw new Error("Selecione um arquivo de imagem.");
	}
	const config = configFor(purpose);
	const bitmap = await fileToBitmap(file);
	const { w, h } = fit(
		bitmap.width,
		bitmap.height,
		config.maxWidth,
		config.maxHeight,
	);
	const side = Math.max(w, h);
	const canvas = document.createElement("canvas");
	canvas.width = config.square ? side : w;
	canvas.height = config.square ? side : h;
	const ctx = canvas.getContext("2d")!;
	ctx.imageSmoothingQuality = "high";
	ctx.drawImage(
		bitmap,
		(canvas.width - w) / 2,
		(canvas.height - h) / 2,
		w,
		h,
	);
	bitmap.close?.();
	const encoded =
		config.outputMime[0] === "image/png"
			? await encodePngOrFallback(canvas)
			: {
					blob: await canvasToBlob(
						canvas,
						"image/webp",
						WEBP_QUALITY,
					),
					contentType: "image/webp" as const,
				};

	let blob = encoded.blob;
	let contentType = encoded.contentType;
	let width = canvas.width;
	let height = canvas.height;

	// O servidor só aceita o arquivo se ele couber no teto da finalidade.
	// Se a primeira codificação passou, recodifica com menos qualidade
	// (e, se preciso, menos dimensões) em vez de devolver erro.
	if (blob.size > config.maxBytes) {
		const types: UploadContentType[] =
			config.outputMime[0] === "image/png"
				? ["image/png", "image/webp"]
				: ["image/webp"];
		const fitted = await encodeCanvasUnderBudget(canvas, {
			maxBytes: config.maxBytes,
			types,
			minSide: 64,
		});
		if (!fitted) {
			throw new Error(
				`Não foi possível reduzir a imagem para ${Math.round(config.maxBytes / 1024)} KB.`,
			);
		}
		blob = fitted.blob;
		contentType = fitted.contentType;
		width = fitted.width;
		height = fitted.height;
	}

	return {
		blob,
		width,
		height,
		contentType,
	};
}
