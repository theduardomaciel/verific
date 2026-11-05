import { describe, expect, it } from "vitest";

import { defaultCertificateSettings } from "@verific/drizzle/certificate-settings";

import { buildStarterCertificateLayout } from "./template";

describe("buildStarterCertificateLayout", () => {
	it("gera intro com artigo e corpo com edição/sigla/modalidade", () => {
		const settings = {
			...defaultCertificateSettings(),
			issuer: {
				institution: "Instituto de Computação da UFAL",
				institutionArticle: "O" as const,
				edition: "8ª",
				acronym: "Secomp",
				modality: "presencial" as const,
			},
		};
		const layout = buildStarterCertificateLayout({
			kind: "participant",
			scope: "event",
			settings,
			eventName: "Semana de Computação",
		}) as unknown as {
			elements: { id: string; content?: string }[];
		};
		const intro = layout.elements.find((element) => element.id === "intro");
		const body = layout.elements.find((element) => element.id === "body");
		expect(intro?.content).toContain("O Instituto");
		expect(body?.content).toContain("na 8ª edição");
		expect(body?.content).toContain("**Semana de Computação** (Secomp)");
		expect(body?.content).toContain("presencialmente");
		expect(body?.content).toContain("**{{workload}}**");
	});

	it("gera corpo por atividade com placeholders de gênero", () => {
		const settings = defaultCertificateSettings();
		const layout = buildStarterCertificateLayout({
			kind: "speaker",
			scope: "activity",
			settings,
			eventName: "Secomp",
		}) as unknown as {
			elements: { id: string; content?: string }[];
		};
		const body = layout.elements.find((element) => element.id === "body");
		expect(body?.content).toContain("{{role}}");
		expect(body?.content).toContain("{{activity_title}}");
		expect(body?.content).toContain("{{do_da}}");
	});
});
