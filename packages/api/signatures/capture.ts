import sharp from "sharp";

import { storage } from "../lib/storage";

import type { Sharp } from "sharp";

/**
 * Assinatura manuscrita recebida pelo link público.
 *
 * O navegador manda um data URL: o canvas exporta PNG com fundo transparente
 * (traço preto sobre alpha), e o upload de arquivo aceita PNG ou JPEG. Aqui a
 * imagem é normalizada antes de ir para o storage — não confiamos no tamanho
 * nem no formato que chega de uma página sem autenticação:
 *
 * - teto de tamanho no payload decodificado;
 * - `trim()` no espaço em branco, senão a assinatura fica minúscula no canto do
 *   bloco do certificado;
 * - reencode para PNG (o renderer escolhe `embedPng` pelo content-type);
 * - recusa de imagem vazia, que é o que acontece quando a pessoa abre o canvas
 *   e clica em enviar sem desenhar.
 */

/** 4 MiB de data URL — ~3 MiB de PNG, muito acima de qualquer assinatura. */
export const MAX_CAPTURE_BYTES = 4 * 1024 * 1024;

/** Dimensões finais: nítido a 300 DPI em ~10 cm de largura. */
const MAX_WIDTH = 1200;
const MAX_HEIGHT = 400;

/** Abaixo disto a imagem é considerada vazia (traço perdido no trim). */
const MIN_WIDTH = 60;
const MIN_HEIGHT = 20;

const DATA_URL_RE = /^data:image\/(png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/;

export class CaptureError extends Error {
	readonly code: "invalid_format" | "too_large" | "unreadable" | "empty";
	constructor(code: CaptureError["code"], message: string) {
		super(message);
		this.name = "CaptureError";
		this.code = code;
	}
}

/** Decodifica o data URL em bytes, sem confiar no que veio. */
export function decodeCaptureDataUrl(dataUrl: string): Buffer {
	const match = DATA_URL_RE.exec(dataUrl.trim());
	if (!match) {
		throw new CaptureError(
			"invalid_format",
			"Envie a assinatura como PNG ou JPEG.",
		);
	}
	const base64 = match[2]?.replace(/\s/g, "") ?? "";
	// Estima antes de decodificar: base64 infla ~33%, e um payload gigante não
	// deve nem chegar a alocar o buffer.
	if (Math.floor((base64.length * 3) / 4) > MAX_CAPTURE_BYTES) {
		throw new CaptureError(
			"too_large",
			"A imagem da assinatura é grande demais.",
		);
	}
	const bytes = Buffer.from(base64, "base64");
	if (bytes.length === 0) {
		throw new CaptureError("invalid_format", "A imagem está vazia.");
	}
	if (bytes.length > MAX_CAPTURE_BYTES) {
		throw new CaptureError(
			"too_large",
			"A imagem da assinatura é grande demais.",
		);
	}
	return bytes;
}

export interface NormalizedCapture {
	bytes: Uint8Array;
	contentType: "image/png";
	width: number;
	height: number;
}

/**
 * Normaliza para PNG: corta o branco, limita as dimensões e recusa imagem
 * vazia. Separado do upload para o teste poder exercitar sem storage.
 */
export async function normalizeCapture(
	bytes: Buffer,
): Promise<NormalizedCapture> {
	let pipeline: Sharp;
	try {
		pipeline = sharp(bytes, { failOn: "error" }).rotate();
	} catch {
		throw new CaptureError("unreadable", "Não foi possível ler a imagem.");
	}

	let output: Buffer;
	try {
		output = await pipeline
			.trim({ threshold: 12 })
			.resize({
				width: MAX_WIDTH,
				height: MAX_HEIGHT,
				fit: "inside",
				withoutEnlargement: true,
			})
			.png({ compressionLevel: 9 })
			.toBuffer();
	} catch {
		throw new CaptureError(
			"unreadable",
			"Não foi possível processar a imagem.",
		);
	}

	const metadata = await sharp(output).metadata();
	const width = metadata.width ?? 0;
	const height = metadata.height ?? 0;
	if (width < MIN_WIDTH || height < MIN_HEIGHT) {
		throw new CaptureError(
			"empty",
			"A assinatura está em branco. Desenhe ou envie uma imagem com o traço.",
		);
	}

	return {
		bytes: new Uint8Array(output),
		contentType: "image/png",
		width,
		height,
	};
}

/**
 * Normaliza e grava. A chave fica sob `signature-captured/`, finalidade
 * privada: assinatura coletada não é material público como a arte enviada pelo
 * painel, e o PDF a busca por URL assinada de curta duração.
 */
export async function storeCapture(input: {
	projectId: string;
	requestId: string;
	dataUrl: string;
}): Promise<{ key: string; url: string; width: number; height: number }> {
	const raw = decodeCaptureDataUrl(input.dataUrl);
	const normalized = await normalizeCapture(raw);
	const key = storage.buildKey("signature-captured", input.projectId, "png");
	await storage.putObject({
		key,
		bytes: normalized.bytes,
		contentType: normalized.contentType,
	});
	return {
		key,
		url: storage.getPublicUrl(key),
		width: normalized.width,
		height: normalized.height,
	};
}
