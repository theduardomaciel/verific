import {
	acceptedMimeTypes,
	maxSourceBytes,
	IMAGE_PURPOSES,
	type ClientUploadPurpose,
} from "@verific/api/uploads";

const MIME_LABEL: Record<string, string> = {
	"image/png": "PNG",
	"image/jpeg": "JPG",
	"image/webp": "WebP",
	"image/svg+xml": "SVG",
	"application/pdf": "PDF",
	"application/zip": "ZIP",
};

const EXTENSION_LABEL: Record<string, string> = {
	".png": "PNG",
	".jpg": "JPG",
	".jpeg": "JPG",
	".webp": "WebP",
	".svg": "SVG",
	".pdf": "PDF",
};

export function formatBytes(bytes: number): string {
	if (!Number.isFinite(bytes) || bytes < 0) return "—";
	if (bytes < 1024) return `${bytes} B`;
	const units = ["KB", "MB", "GB"];
	let value = bytes / 1024;
	let unit = 0;
	while (value >= 1024 && unit < units.length - 1) {
		value /= 1024;
		unit += 1;
	}
	const formatted = new Intl.NumberFormat("pt-BR", {
		maximumFractionDigits: value < 10 ? 1 : 0,
	}).format(value);
	return `${formatted} ${units[unit]}`;
}

export function formatDimensions(pixels: { w: number; h: number }): string {
	return `${pixels.w} × ${pixels.h} px`;
}

/** Rótulo curto de um content-type ("PNG", "JPG", "PDF"...). */
export function formatMime(mime: string): string {
	return MIME_LABEL[mime] ?? mime.replace("image/", "").toUpperCase();
}

/** Rótulo curto de uma extensão de arquivo. */
export function formatExtension(name: string): string {
	const dot = name.lastIndexOf(".");
	if (dot < 0) return "";
	return EXTENSION_LABEL[name.slice(dot).toLowerCase()] ?? "";
}

/** `accept` do seletor de arquivos para a finalidade. */
export function uploadAccept(purpose: ClientUploadPurpose): string {
	const mimes = acceptedMimeTypes(purpose);
	// O SVG do crachá é rasterizado no cliente, mas a finalidade só aceita
	// PNG/JPEG/PDF no servidor — por isso a extensão entra só no seletor.
	const extra = purpose === "badge-artwork" ? [".svg"] : [];
	return [...mimes, ...extra].join(",");
}

/**
 * Linha técnica exibida no campo vazio: formatos + limite aplicável.
 * Para finalidades otimizadas falamos do resultado (dimensões), não do
 * tamanho do arquivo original — um JPEG grande é recodificado no cliente.
 */
export function describeUpload(purpose: ClientUploadPurpose): string {
	const config = IMAGE_PURPOSES[purpose];
	const formats = acceptedMimeTypes(purpose).map(formatMime);
	if (purpose === "badge-artwork") {
		// SVG é rasterizado no cliente; a ordem acompanha o seletor.
		formats.splice(2, 0, "SVG");
	}
	const uniqueFormats = [...new Set(formats)];
	const formatsLabel = joinLabels(uniqueFormats);
	if (config.kind === "optimized") {
		const max = `até ${config.maxWidth} × ${config.maxHeight} px`;
		return `${formatsLabel} · ${max}${config.square ? " (quadrada)" : ""}`;
	}
	return `${formatsLabel} · até ${formatBytes(config.maxBytes)}`;
}

/** Teto do arquivo original; `undefined` para finalidades otimizadas. */
export function maxSourceUploadBytes(
	purpose: ClientUploadPurpose,
): number | undefined {
	return maxSourceBytes(purpose) ?? undefined;
}

export function joinLabels(labels: readonly string[]): string {
	if (labels.length <= 1) return labels[0] ?? "";
	if (labels.length === 2) return `${labels[0]} ou ${labels[1]}`;
	return `${labels.slice(0, -1).join(", ")} ou ${labels.at(-1)}`;
}
