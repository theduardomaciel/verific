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
		expect(snapshot.overrides).toEqual({});
	});
});
