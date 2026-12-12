/**
 * Regras de upload compartilhadas entre servidor (validação + URLs
 * pré-assinadas) e cliente (accept, textos de apoio e pré-validação).
 *
 * Este módulo NÃO pode importar código de servidor (`@verific/env`, AWS SDK):
 * ele é consumido pelo bundle do navegador.
 */

/** Finalidades que o cliente pode solicitar em `requestImageUpload`. */
export const CLIENT_UPLOAD_PURPOSES = [
	"event-logo",
	"event-logo-wide",
	"event-cover",
	"event-thumbnail",
	"speaker",
	"activity-banner",
	"badge-artwork",
	"certificate-artwork",
	"signature-artwork",
] as const;

export type ClientUploadPurpose = (typeof CLIENT_UPLOAD_PURPOSES)[number];

export type ImagePurpose =
	| ClientUploadPurpose
	| "certificate-pdf"
	| "certificate-zip"
	| "signature-captured";

/** Tipos que o otimizador client-side entrega ao upload. */
export type UploadContentType = "image/png" | "image/webp";

/** Formatos que o otimizador consegue ler no navegador. */
export const OPTIMIZED_IMAGE_ACCEPT = [
	"image/png",
	"image/jpeg",
	"image/webp",
	"image/svg+xml",
] as const;

export interface OptimizedPurposeConfig {
	readonly kind: "optimized";
	readonly maxWidth: number;
	readonly maxHeight: number;
	/** Teto do arquivo entregue pelo otimizador (não do arquivo original). */
	readonly maxBytes: number;
	/** Tipos de saída aceitos, em ordem de preferência. */
	readonly outputMime: readonly UploadContentType[];
	readonly cacheControl: string;
	/** Centro do conteúdo num canvas quadrado e transparente. */
	readonly square?: boolean;
}

export interface PassthroughPurposeConfig {
	readonly kind: "passthrough";
	readonly maxBytes: number;
	readonly allowedMime: readonly string[];
	readonly cacheControl: string;
}

export type PurposeConfig = OptimizedPurposeConfig | PassthroughPurposeConfig;

// PNG preserva alpha e é renderizado por Gmail/Outlook; WebP é o padrão
// enxuto para as finalidades que não vão para e-mail.
const PNG_MIME = "image/png";
const WEBP_MIME = "image/webp";

const OPTIMIZED_CACHE_CONTROL = "public, max-age=31536000, immutable";

export const IMAGE_PURPOSES: Record<ImagePurpose, PurposeConfig> = {
	"event-logo": {
		kind: "optimized",
		maxWidth: 512,
		maxHeight: 512,
		maxBytes: 512 * 1024,
		outputMime: [PNG_MIME, WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
		square: true,
	},
	"event-logo-wide": {
		kind: "optimized",
		maxWidth: 768,
		maxHeight: 384,
		maxBytes: 512 * 1024,
		outputMime: [PNG_MIME, WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	"event-cover": {
		kind: "optimized",
		maxWidth: 1920,
		maxHeight: 1080,
		maxBytes: 1024 * 1024,
		outputMime: [WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	"event-thumbnail": {
		kind: "optimized",
		maxWidth: 1200,
		maxHeight: 630,
		maxBytes: 512 * 1024,
		outputMime: [WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	speaker: {
		kind: "optimized",
		maxWidth: 512,
		maxHeight: 512,
		maxBytes: 512 * 1024,
		outputMime: [WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	"activity-banner": {
		kind: "optimized",
		maxWidth: 1600,
		maxHeight: 900,
		maxBytes: 1024 * 1024,
		outputMime: [WEBP_MIME],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	// Arte do crachá: enviada como está (PNG/JPEG/PDF), sem conversão
	// para WebP nem redimensionamento — nitidez máxima na impressão.
	// SVG é rasterizado no cliente (≥300dpi) antes do upload.
	"badge-artwork": {
		kind: "passthrough",
		maxBytes: 5 * 1024 * 1024,
		allowedMime: ["image/png", "image/jpeg", "application/pdf"],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	// PDF privado gerado pelo servidor; não é servido por URL pública.
	"certificate-pdf": {
		kind: "passthrough",
		maxBytes: 20 * 1024 * 1024,
		allowedMime: ["application/pdf"],
		cacheControl: "private, max-age=0, no-store",
	},
	// Derivada otimizada da arte do certificado (JPEG), pública.
	"certificate-artwork": {
		kind: "passthrough",
		maxBytes: 10 * 1024 * 1024,
		allowedMime: ["image/png", "image/jpeg"],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	// Assinatura (PNG transparente), pública.
	"signature-artwork": {
		kind: "passthrough",
		maxBytes: 2 * 1024 * 1024,
		allowedMime: ["image/png"],
		cacheControl: OPTIMIZED_CACHE_CONTROL,
	},
	// ZIP privado de exportação; o download usa URL assinada curta.
	"certificate-zip": {
		kind: "passthrough",
		maxBytes: 250 * 1024 * 1024,
		allowedMime: ["application/zip"],
		cacheControl: "private, max-age=0, no-store",
	},
	// Assinatura coletada pelo link público (desenhada ou enviada). Privada:
	// diferente da arte que o painel envia, esta não é material de divulgação —
	// o PDF a busca por URL assinada de curta duração.
	"signature-captured": {
		kind: "passthrough",
		maxBytes: 4 * 1024 * 1024,
		allowedMime: ["image/png"],
		cacheControl: "private, max-age=0, no-store",
	},
};

export function isPassthroughPurpose(purpose: ImagePurpose): boolean {
	return IMAGE_PURPOSES[purpose].kind === "passthrough";
}

/**
 * Objeto privado: não é servido pela URL pública. Quem precisa ler (o renderer
 * do PDF, a prévia no painel) tem que pedir uma URL assinada de curta duração.
 */
export function isPrivatePurpose(purpose: ImagePurpose): boolean {
	return IMAGE_PURPOSES[purpose].cacheControl.startsWith("private");
}

/** Tipos que o seletor de arquivos deve aceitar para a finalidade. */
export function acceptedMimeTypes(purpose: ImagePurpose): readonly string[] {
	const config = IMAGE_PURPOSES[purpose];
	return config.kind === "passthrough"
		? config.allowedMime
		: OPTIMIZED_IMAGE_ACCEPT;
}

/** Teto de tamanho do arquivo original (só finalidades passthrough). */
export function maxSourceBytes(purpose: ImagePurpose): number | null {
	const config = IMAGE_PURPOSES[purpose];
	return config.kind === "passthrough" ? config.maxBytes : null;
}
