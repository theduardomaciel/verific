import { describe, expect, it } from "vitest";

import {
	certificateSettingsSchema,
	defaultCertificateSettings,
	parseCertificateSettings,
} from "./certificate-settings";

describe("certificateSettingsSchema", () => {
	it("aplica defaults seguros", () => {
		const settings = defaultCertificateSettings();

		expect(settings.reception.mode).toBe("fixed");
		expect(settings.minimumWorkload.enabled).toBe(false);
		expect(settings.publicPage.allowedFormFieldKeys).toEqual([]);
		expect(settings.roleMap.lecture.role).toBe("palestrante");
		expect(settings.nameEdit.allowParticipantEdit).toBe(false);
		expect(settings.overlapPolicy).toBe("block");
	});

	it("aceita o modo de sobreposição liberada (opt-in explícito)", () => {
		const settings = parseCertificateSettings({ overlapPolicy: "allow" });

		expect(settings.overlapPolicy).toBe("allow");
	});

	it("rejeita períodos sobrepostos", () => {
		const result = certificateSettingsSchema.safeParse({
			reception: {
				mode: "periods",
				periods: [
					{
						id: "m",
						label: "Manhã",
						start: "08:00",
						end: "12:00",
						minutes: 30,
					},
					{
						id: "t",
						label: "Tarde",
						start: "11:00",
						end: "18:00",
						minutes: 30,
					},
				],
			},
		});

		expect(result.success).toBe(false);
	});

	it("rejeita período com fim antes do início", () => {
		const result = certificateSettingsSchema.safeParse({
			reception: {
				mode: "periods",
				periods: [
					{
						id: "m",
						label: "Manhã",
						start: "12:00",
						end: "08:00",
						minutes: 30,
					},
				],
			},
		});

		expect(result.success).toBe(false);
	});

	it("exige ao menos um período no modo períodos", () => {
		const result = certificateSettingsSchema.safeParse({
			reception: { mode: "periods", periods: [] },
		});

		expect(result.success).toBe(false);
	});

	it("exige minutos quando a carga mínima está ativa", () => {
		const result = certificateSettingsSchema.safeParse({
			minimumWorkload: { enabled: true, minutes: 0 },
		});

		expect(result.success).toBe(false);
	});

	it("preenche o mapa de papéis mesmo com entrada parcial", () => {
		const settings = parseCertificateSettings({
			roleMap: {
				lecture: { role: "convidada", gender: "f" },
			},
		});

		expect(settings.roleMap.lecture.role).toBe("convidada");
		expect(settings.roleMap["round-table"].role).toBe("integrante");
	});
});
