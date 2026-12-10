import { describe, expect, it } from "vitest";

import {
	certificateSnapshotSchema,
	parseCertificateTemplateLayout,
} from "./certificate-template";

describe("certificate template", () => {
	it("aplica defaults de página e elementos", () => {
		const layout = parseCertificateTemplateLayout({});

		expect(layout.page).toEqual({ size: "a4", orientation: "landscape" });
		expect(layout.elements).toEqual([]);
	});

	it("completa elementos antigos com line-height, overflow e canto do QR", () => {
		const layout = parseCertificateTemplateLayout({
			elements: [
				{
					id: "e1",
					type: "verification",
					enabled: true,
					x: 0.1,
					y: 0.1,
					w: 0.3,
					h: 0.2,
					align: "left",
					anchor: "top",
					family: "Poppins",
					fontSizePt: 12,
					minFontSizePt: 8,
					weight: 400,
					color: "#111111",
					maxLines: 4,
					message: "Verifique em {{verification_url}}",
				},
			],
		});

		const element = layout.elements[0];
		expect(element?.lineHeight).toBe(1.3);
		expect(element?.overflow).toBe("ellipsis");
		expect(element?.qrCorner).toBe("bottom-right");
	});

	it("deixa o limite de linhas sem valor por padrão e aceita valores altos", () => {
		const base = {
			id: "e1",
			type: "text",
			enabled: true,
			x: 0.1,
			y: 0.1,
			w: 0.3,
			h: 0.2,
			align: "left",
			anchor: "top",
			family: "Poppins",
			fontSizePt: 12,
			minFontSizePt: 8,
			weight: 400,
			color: "#111111",
		};
		const layout = parseCertificateTemplateLayout({
			elements: [
				base,
				{ ...base, id: "e2", maxLines: 23 },
				{ ...base, id: "e3", maxLines: null, boxMode: "scale" },
			],
		});

		expect(layout.elements[0]?.maxLines).toBeNull();
		expect(layout.elements[1]?.maxLines).toBe(23);
		expect(layout.elements[2]?.maxLines).toBeNull();
		expect(layout.elements[0]?.boxMode).toBe("fit");
		expect(layout.elements[2]?.boxMode).toBe("scale");
		expect(layout.elements[0]?.locked).toBe(false);
	});

	it("ignora o limite de linhas em campos dinâmicos", () => {
		const base = {
			enabled: true,
			x: 0.1,
			y: 0.1,
			w: 0.3,
			h: 0.2,
			align: "left",
			anchor: "top",
			family: "Poppins",
			fontSizePt: 12,
			minFontSizePt: 8,
			weight: 400,
			color: "#111111",
			maxLines: 2,
		};
		const layout = parseCertificateTemplateLayout({
			elements: [
				{
					...base,
					id: "name",
					type: "dynamic_field",
					field: "participant_name",
				},
				{ ...base, id: "text", type: "text" },
			],
		});

		expect(layout.elements[0]?.maxLines).toBeNull();
		expect(layout.elements[1]?.maxLines).toBe(2);
	});

	it("valida o snapshot mínimo do certificado", () => {
		const snapshot = certificateSnapshotSchema.parse({
			holderName: "Ana",
			workloadMinutes: 60,
			event: {
				name: "Secomp",
				startDate: "2026-10-26T00:00:00.000Z",
				endDate: "2026-10-30T00:00:00.000Z",
				institution: "UFAL",
				modality: "presencial",
			},
		});

		expect(snapshot.roleLabel).toBe("");
		expect(snapshot.activities).toEqual([]);
		expect(snapshot.reception).toEqual([]);
		expect(snapshot.overrides).toEqual({});
	});

	it("preserva os créditos de recepção do snapshot", () => {
		const snapshot = certificateSnapshotSchema.parse({
			holderName: "Ana",
			workloadMinutes: 90,
			reception: [
				{
					day: "2026-10-26",
					minutes: 30,
					reason: "period",
					periodLabel: "Manhã",
				},
			],
			event: {
				name: "Secomp",
				startDate: "2026-10-26T00:00:00.000Z",
				endDate: "2026-10-30T00:00:00.000Z",
				institution: "UFAL",
				modality: "presencial",
			},
		});

		expect(snapshot.reception).toEqual([
			{
				day: "2026-10-26",
				minutes: 30,
				reason: "period",
				periodLabel: "Manhã",
			},
		]);
	});
});
