import { describe, expect, it } from "vitest";

import {
	allowsPerActivityParticipant,
	certificateSettingsSchema,
	defaultCertificateSettings,
	parseCertificateSettings,
} from "./certificate-settings";

const ACTIVITY_ID = "3f1c6f0e-1f4e-4c34-9d2b-1b1e0b0a9c11";
const OTHER_ACTIVITY_ID = "5a8f2d61-6c2b-4f7e-8a1d-2c9f4b3e7d05";

describe("certificateSettingsSchema", () => {
	it("aplica defaults seguros", () => {
		const settings = defaultCertificateSettings();

		expect(settings.reception.mode).toBe("fixed");
		expect(settings.reception.requiresActivity).toBe(true);
		expect(settings.issuance.mode).toBe("organizer");
		expect(settings.minimumWorkload.enabled).toBe(false);
		expect(settings.publicPage.allowedFormFieldKeys).toEqual([]);
		expect(settings.roleMap.lecture.role).toBe("palestrante");
		expect(settings.nameEdit.allowParticipantEdit).toBe(false);
		expect(settings.confirmation.editableFieldKeys).toEqual([]);
		expect(settings.overlapPolicy).toBe("block");
		expect(settings.holderScopes).toEqual({
			event: true,
			reception: true,
			activity: true,
		});
	});

	it("exige ao menos um documento para o titular emitir", () => {
		const result = certificateSettingsSchema.safeParse({
			holderScopes: { event: false, reception: false, activity: false },
		});

		expect(result.success).toBe(false);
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

	it("aceita a emissão sob demanda pelo titular", () => {
		const settings = parseCertificateSettings({
			issuance: { mode: "on_demand" },
		});

		expect(settings.issuance.mode).toBe("on_demand");
	});

	it("libera campos da conferência sem selar as regras", () => {
		const settings = parseCertificateSettings({
			confirmation: { editableFieldKeys: ["curso", "instituicao"] },
		});

		expect(settings.confirmation.editableFieldKeys).toEqual([
			"curso",
			"instituicao",
		]);
	});

	it("permite desligar o piso de recepção", () => {
		const settings = parseCertificateSettings({
			reception: { mode: "fixed", requiresActivity: false },
		});

		expect(settings.reception.requiresActivity).toBe(false);
		expect(settings.reception.mode).toBe("fixed");
	});

	/**
	 * `version` é `z.literal(1)`: bumpar quebraria o parse de toda linha já
	 * gravada, e `parseCertificateSettings` cairia nos defaults, apagando a
	 * configuração do evento. Campos novos entram com `.default()`, sem bump.
	 */
	it("mantém a versão 1 ao receber campos novos", () => {
		const settings = parseCertificateSettings({
			version: 1,
			issuance: { mode: "on_demand" },
			reception: { mode: "fixed", requiresActivity: false },
		});

		expect(settings.version).toBe(1);
		expect(settings.issuance.mode).toBe("on_demand");
		expect(settings.reception.requiresActivity).toBe(false);
	});

	it("não descarta a configuração de uma linha antiga", () => {
		const settings = parseCertificateSettings({
			issuer: { institution: "UFAL", institutionArticle: "A" },
			overlapPolicy: "allow",
		});

		expect(settings.issuer.institution).toBe("UFAL");
		expect(settings.overlapPolicy).toBe("allow");
		expect(settings.issuance.mode).toBe("organizer");
	});

	it("liga o convite de emissão por padrão em linhas sem a chave", () => {
		const settings = parseCertificateSettings({
			notifications: { sendAvailable: false, sendMinimumNotMet: false },
		});

		expect(settings.notifications).toEqual({
			sendAvailable: false,
			sendMinimumNotMet: false,
			sendReadyToIssue: true,
		});
	});
});

/**
 * A marca de "todas as atividades" é o que separa "todas" de "nenhuma": sem
 * ela, a lista vazia só sabia dizer todas.
 */
describe("atividades do documento por atividade", () => {
	it("vale como todas em uma linha antiga com a lista vazia", () => {
		const settings = parseCertificateSettings({
			perActivityParticipantActivityIds: [],
		});

		expect(settings.perActivityParticipantAll).toBe(true);
		expect(allowsPerActivityParticipant(settings, ACTIVITY_ID)).toBe(true);
	});

	it("deriva da lista explícita de uma linha antiga", () => {
		const settings = parseCertificateSettings({
			perActivityParticipantActivityIds: [ACTIVITY_ID],
		});

		expect(settings.perActivityParticipantAll).toBe(false);
		expect(allowsPerActivityParticipant(settings, ACTIVITY_ID)).toBe(true);
		expect(allowsPerActivityParticipant(settings, OTHER_ACTIVITY_ID)).toBe(
			false,
		);
	});

	it("não deixa nenhuma atividade emitir com a marca desligada", () => {
		const settings = parseCertificateSettings({
			perActivityParticipantAll: false,
			perActivityParticipantActivityIds: [],
		});

		expect(settings.perActivityParticipantAll).toBe(false);
		expect(allowsPerActivityParticipant(settings, ACTIVITY_ID)).toBe(false);
	});

	it("ignora a lista enquanto todas as atividades emitem", () => {
		const settings = parseCertificateSettings({
			perActivityParticipantAll: true,
			perActivityParticipantActivityIds: [OTHER_ACTIVITY_ID],
		});

		expect(allowsPerActivityParticipant(settings, ACTIVITY_ID)).toBe(true);
	});
});
