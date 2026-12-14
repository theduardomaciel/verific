import { describe, expect, it } from "vitest";

import { formatSignatureLogEntry, type SignatureLogEntry } from "./pdf";

const entry: SignatureLogEntry = {
	signerName: "Ana Souza",
	signerTitle: "Coordenação geral",
	signerRole: "coordenação",
	email: "ana@ufal.br",
	cpf: "12345678909",
	ip: "200.17.112.28",
	authMethodLabel: "Token por e-mail",
	signedAt: new Date("2026-12-12T20:32:00.000Z"),
	evidenceHead: "abc123",
	steps: [
		{ label: "Convite enviado", at: new Date("2026-12-12T20:20:00.000Z") },
		{
			label: "Assinatura registrada",
			at: new Date("2026-12-12T20:32:00.000Z"),
		},
	],
};

const NONE = { showEmail: false, showCpf: false, showIp: false };

/**
 * Esta função decide o que é impresso dentro de um PDF que circula. O teste é
 * sobre exposição: com as opções desligadas, nenhum dado de contato,
 * documento ou localização pode aparecer no texto.
 */
describe("formatSignatureLogEntry", () => {
	it("não imprime e-mail, CPF nem IP por padrão", () => {
		const text = JSON.stringify(formatSignatureLogEntry(entry, NONE));

		expect(text).not.toContain("ana@ufal.br");
		expect(text).not.toContain("123.456.789-09");
		expect(text).not.toContain("200.17.112.28");
	});

	it("imprime só o que foi habilitado, com CPF mascarado", () => {
		const { details } = formatSignatureLogEntry(entry, {
			showEmail: false,
			showCpf: true,
			showIp: false,
		});
		const text = details.join(" ");

		expect(text).toContain("CPF 123.456.789-09");
		expect(text).not.toContain("ana@ufal.br");
		expect(text).not.toContain("200.17.112.28");
	});

	it("traz nome, cargo, método, instantes e a cabeça da trilha", () => {
		const formatted = formatSignatureLogEntry(entry, NONE);

		expect(formatted.heading).toBe("Ana Souza");
		expect(formatted.details[0]).toBe("Coordenação geral · coordenação");
		expect(formatted.details[1]).toContain("Token por e-mail");
		expect(formatted.steps).toContain("Convite enviado");
		expect(formatted.steps).toContain("Assinatura registrada");
		expect(formatted.chain).toContain("abc123");
	});

	it("omite partes vazias em vez de imprimir separador solto", () => {
		const formatted = formatSignatureLogEntry(
			{
				...entry,
				signerTitle: "  ",
				signerRole: null,
				evidenceHead: null,
			},
			NONE,
		);

		// Sem cargo e função a linha de identidade não existe: sobra só a do
		// método/instante, em vez de um "·" solto.
		expect(formatted.details).toHaveLength(1);
		expect(formatted.details[0]).toContain("assinou em");
		expect(formatted.chain).toBeNull();
	});
});
