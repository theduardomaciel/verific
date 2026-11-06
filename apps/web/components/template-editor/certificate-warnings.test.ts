import { describe, expect, it } from "vitest";

import type { CertificateTemplateLayout } from "@verific/drizzle/certificate-template";

import { certificateWarnings } from "./certificate-warnings";

function layout(
	overrides: Partial<CertificateTemplateLayout> = {},
): CertificateTemplateLayout {
	return {
		version: 1,
		page: { size: "a4", orientation: "landscape" },
		artworkUrl: "",
		artworkName: "",
		artworkPixels: null,
		elements: [
			{
				id: "verification",
				type: "verification",
				enabled: true,
				x: 0.7,
				y: 0.06,
				w: 0.25,
				h: 0.18,
				align: "right",
				anchor: "top",
				family: "Poppins",
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				color: "#111111",
				maxLines: 4,
				content: "",
				message: "Verifique {{code}}",
				showQr: true,
				showCode: true,
				qrSizeMm: 15,
			},
		],
		...overrides,
	} as CertificateTemplateLayout;
}

describe("certificateWarnings", () => {
	it("exige bloco de verificação para ficar pronto", () => {
		const warnings = certificateWarnings({
			layout: layout({ elements: [] }),
		});
		expect(
			warnings.some((warning) => warning.includes("verificação")),
		).toBe(true);
	});

	it("alerta QR pequeno e arte em baixa resolução", () => {
		const warnings = certificateWarnings({
			layout: layout({
				artworkUrl: "https://example.com/arte.jpg",
				artworkPixels: { w: 800, h: 600 },
			}),
		});
		expect(warnings.length).toBeGreaterThan(0);
	});

	it("não reclama de modelo válido", () => {
		const warnings = certificateWarnings({
			layout: layout({
				artworkUrl: "https://example.com/arte.jpg",
				artworkPixels: { w: 3508, h: 2480 },
			}),
		});
		expect(warnings).toEqual([]);
	});
});
