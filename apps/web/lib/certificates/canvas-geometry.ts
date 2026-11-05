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
 * Geometria do overlay de edição inline, em % do contêiner do canvas.
 * O viewBox tem padding simétrico em x e y, então a conversão é linear.
 */
export function certificateOverlayGeometry(element: {
	x: number;
	y: number;
	w: number;
	h: number;
	fontSizePt: number;
}): {
	left: string;
	top: string;
	width: string;
	minHeight: string;
	fontSizeCqw: string;
} {
	const total = 1 + CERT_PAD * 2;
	return {
		left: `${((CERT_PAD + element.x) / total) * 100}%`,
		top: `${((CERT_PAD + element.y) / total) * 100}%`,
		width: `${(element.w / total) * 100}%`,
		minHeight: `${(element.h / total) * 100}%`,
		fontSizeCqw: `${(element.fontSizePt / (total * CERT_PAGE_WIDTH_PT)) * 100}cqw`,
	};
}
