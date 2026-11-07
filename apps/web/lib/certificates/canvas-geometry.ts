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
	view: { x: number; y: number; w: number } = {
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
	const visible = view.w;
	return {
		left: `${((element.x - view.x) / visible) * 100}%`,
		top: `${((element.y - view.y) / visible) * 100}%`,
		width: `${(element.w / visible) * 100}%`,
		minHeight: `${(element.h / visible) * 100}%`,
		fontSizeCqw: `${(element.fontSizePt / CERT_PAGE_WIDTH_PT / visible) * 100}cqw`,
	};
}
