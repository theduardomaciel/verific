import { describe, expect, it } from "vitest";

import {
	DEFAULT_VERIFICATION_MESSAGE,
	type CertificateTemplateElement,
} from "@verific/drizzle/certificate-template";

import {
	CERT_ASPECT,
	CERT_PAD,
	CERT_PAGE_WIDTH_PT,
	certificateOverlayGeometry,
	elementRawText,
	toViewUnits,
} from "./canvas-geometry";

// Anotado com o tipo do elemento: sem isso, cada campo novo do schema quebra
// este arquivo com uma mensagem sobre "propriedades faltando" que não diz
// respeito ao que o teste mede.
const base: CertificateTemplateElement = {
	id: "el",
	type: "text",
	enabled: true,
	locked: false,
	x: 0,
	y: 0,
	w: 0.2,
	h: 0.1,
	align: "left",
	anchor: "top",
	family: "Poppins",
	fontSizePt: 12,
	minFontSizePt: 8,
	weight: 400,
	color: "#111111",
	maxLines: 3,
	lineHeight: 1.3,
	overflow: "ellipsis",
	boxMode: "fit",
	content: "",
	qrCorner: "bottom-right",
	tone: "normal",
	fit: "contain",
	showSignerName: true,
	showSignerTitle: true,
	showSignerTimestamp: true,
	showSignerEvidence: true,
};

describe("elementRawText", () => {
	it("usa a mensagem padrão quando a verificação está vazia", () => {
		expect(
			elementRawText({ ...base, type: "verification", message: "  " }),
		).toBe(DEFAULT_VERIFICATION_MESSAGE);
	});

	it("preserva a mensagem de verificação existente", () => {
		expect(
			elementRawText({
				...base,
				type: "verification",
				message: "Acesse {{verification_url}}",
			}),
		).toBe("Acesse {{verification_url}}");
	});

	it("devolve placeholders dos campos dinâmicos", () => {
		expect(
			elementRawText({
				...base,
				type: "dynamic_field",
				field: "participant_name",
			}),
		).toBe("{{participant_name}}");
	});
});

describe("toViewUnits", () => {
	it("converte frações de página para unidades do viewBox", () => {
		expect(toViewUnits(0)).toBe(0);
		expect(toViewUnits(1)).toBeCloseTo(1 / CERT_ASPECT);
		expect(toViewUnits(CERT_ASPECT)).toBeCloseTo(1);
	});
});

describe("certificateOverlayGeometry", () => {
	it("converte a posição da página para % do contêiner", () => {
		const geometry = certificateOverlayGeometry({
			x: 0.1,
			y: 0.2,
			w: 0.3,
			h: 0.1,
			fontSizePt: 12,
		});
		const total = 1 + CERT_PAD * 2;
		expect(geometry.left).toBe(`${((CERT_PAD + 0.1) / total) * 100}%`);
		expect(geometry.top).toBe(`${((CERT_PAD + 0.2) / total) * 100}%`);
		expect(geometry.width).toBe(`${(0.3 / total) * 100}%`);
		expect(geometry.minHeight).toBe(`${(0.1 / total) * 100}%`);
	});

	it("converte o tamanho da fonte para cqw", () => {
		const geometry = certificateOverlayGeometry({
			x: 0,
			y: 0,
			w: 1,
			h: 1,
			fontSizePt: 12,
		});
		const expected = (12 / ((1 + CERT_PAD * 2) * CERT_PAGE_WIDTH_PT)) * 100;
		expect(geometry.fontSizeCqw).toBe(`${expected}cqw`);
	});

	it("projeta a posição usando o viewport atual", () => {
		const geometry = certificateOverlayGeometry(
			{ x: 0.1, y: 0.2, w: 0.3, h: 0.1, fontSizePt: 12 },
			{ x: 0.05, y: 0.1, w: 0.5 },
		);
		expect(geometry.left).toBe(`${((0.1 - 0.05) / 0.5) * 100}%`);
		expect(geometry.top).toBe(`${((0.2 - 0.1) / 0.5) * 100}%`);
		expect(geometry.width).toBe("60%");
		expect(geometry.minHeight).toBe("20%");
		const expected = (12 / CERT_PAGE_WIDTH_PT / 0.5) * 100;
		expect(geometry.fontSizeCqw).toBe(`${expected}cqw`);
	});
});
