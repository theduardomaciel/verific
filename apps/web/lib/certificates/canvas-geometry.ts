import { pageRectToViewport, type Viewport } from "@verific/document-editor";
import {
	DEFAULT_VERIFICATION_MESSAGE,
	type CertificateTemplateElement,
} from "@verific/drizzle/certificate-template";

/** Página A4 paisagem (297 × 210 mm) em pontos. */
export const CERT_ASPECT = 297 / 210;
/** Padding do viewBox em fração da largura (simétrico em x e y). */
export const CERT_PAD = 0.03;
export const CERT_PAGE_WIDTH_PT = (297 / 25.4) * 72;
export const CERT_PAGE_HEIGHT_PT = (210 / 25.4) * 72;
export const CERT_MM_TO_PT = 72 / 25.4;
/** Largura física da página a 96 DPI (297 mm). */
export const CERT_PAGE_WIDTH_PX = (297 / 25.4) * 96;

/**
 * Folga do recorte, em unidades do viewBox. Mantém a tinta dos textos
 * (ascendentes, descendentes e antialiasing) dentro do recorte mesmo
 * quando a métrica da fonte e o desenho divergem por uma fração de ponto.
 */
export const CERT_CLIP_SAFETY = 0.75 / CERT_PAGE_WIDTH_PT;

/**
 * Fração da página (0..1) para unidade do viewBox. A página usa a largura
 * como unidade nos dois eixos, então y e altura são divididos pela razão
 * de aspecto.
 */
export function toViewUnits(pageFraction: number): number {
	return pageFraction / CERT_ASPECT;
}

/** Texto-fonte do elemento, com fallback para a mensagem de verificação. */
export function elementRawText(element: CertificateTemplateElement): string {
	if (element.type === "dynamic_field") {
		return `{{${element.field ?? "participant_name"}}}`;
	}
	if (element.type === "verification") {
		return element.message?.trim() || DEFAULT_VERIFICATION_MESSAGE;
	}
	if (element.type === "verification_code") return "{{code}}";
	if (element.type === "text") return element.content ?? "";
	return "";
}

/**
 * Geometria do overlay de edição inline, em % do viewport do canvas.
 * O viewport mantém a proporção da página, então a conversão é linear e
 * usa a mesma largura visível (`view.w`) nos dois eixos.
 */
export function certificateOverlayGeometry(
	element: {
		x: number;
		y: number;
		w: number;
		h: number;
		fontSizePt: number;
	},
	view: Viewport = {
		x: -CERT_PAD,
		y: -CERT_PAD,
		w: 1 + CERT_PAD * 2,
	},
): {
	left: string;
	top: string;
	width: string;
	minHeight: string;
	fontSizeCqw: string;
} {
	const frame = pageRectToViewport(element, view);
	return {
		left: `${frame.left * 100}%`,
		top: `${frame.top * 100}%`,
		width: `${frame.width * 100}%`,
		minHeight: `${frame.height * 100}%`,
		fontSizeCqw: `${(element.fontSizePt / CERT_PAGE_WIDTH_PT / view.w) * 100}cqw`,
	};
}
