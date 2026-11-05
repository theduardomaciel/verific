import type { CertificateTemplateLayout } from "@verific/drizzle/certificate-template";

/**
 * Avisos do editor de certificado (puros, testáveis).
 * Espelham as regras do briefing: QR legível, arte em proporção,
 * verificação presente, contraste mínimo.
 */
export function certificateWarnings(input: {
	layout: CertificateTemplateLayout;
}): string[] {
	const warnings: string[] = [];
	const { layout } = input;

	const hasVerification = layout.elements.some(
		(element) => element.type === "verification" && element.enabled,
	);
	if (!hasVerification) {
		warnings.push(
			"Sem bloco de verificação: salve como rascunho, mas o modelo só fica pronto com verificação.",
		);
	}

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (element.type === "verification" && (element.qrSizeMm ?? 15) < 15) {
			warnings.push(
				`QR com ${element.qrSizeMm}mm — mínimo de 15mm para leitura confiável.`,
			);
		}
	}

	if (/\.pdf(?:[?#]|$)/i.test(layout.artworkUrl)) {
		warnings.push(
			"Arte em PDF não é renderizada no PDF final — use PNG ou JPG em A4 paisagem.",
		);
	}

	if (layout.artworkUrl && layout.artworkPixels) {
		const { w, h } = layout.artworkPixels;
		if (w < 1500 || h < 1000) {
			warnings.push(
				`Arte com ${w}×${h}px — ideal 3508×2480px (300dpi em A4 paisagem).`,
			);
		}
		const ratio = w / Math.max(1, h);
		const a4Landscape = 297 / 210;
		if (Math.abs(ratio - a4Landscape) / a4Landscape > 0.02) {
			warnings.push(
				"A proporção da arte difere de A4 paisagem — a arte será esticada no PDF.",
			);
		}
	}

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (
			element.type !== "verification" &&
			contrastRatio(element.color, "#ffffff") < 1.5 &&
			!layout.artworkUrl
		) {
			warnings.push(
				`Texto "${element.id}" quase invisível sem arte de fundo clara.`,
			);
		}
	}

	return warnings;
}

function luminance(hex: string): number {
	const r = Number.parseInt(hex.slice(1, 3), 16) / 255;
	const g = Number.parseInt(hex.slice(3, 5), 16) / 255;
	const b = Number.parseInt(hex.slice(5, 7), 16) / 255;
	const toLinear = (c: number) =>
		c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
}

function contrastRatio(a: string, b: string): number {
	if (!/^#[0-9A-Fa-f]{6}$/.test(a) || !/^#[0-9A-Fa-f]{6}$/.test(b)) return 21;
	const l1 = luminance(a);
	const l2 = luminance(b);
	const lighter = Math.max(l1, l2);
	const darker = Math.min(l1, l2);
	return (lighter + 0.05) / (darker + 0.05);
}
