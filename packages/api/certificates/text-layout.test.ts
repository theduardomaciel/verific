import { describe, expect, it } from "vitest";

import { layoutCertificateText } from "./text-layout";

/** Medidor determinístico: 0.5em por caractere, negrito 0.55em. */
function measure(text: string, bold: boolean, size: number): number {
	return text.length * size * (bold ? 0.55 : 0.5);
}

describe("layoutCertificateText", () => {
	it("quebra linhas dentro da largura máxima", () => {
		const result = layoutCertificateText({
			text: "Ana Paula de Souza",
			size: 20,
			minSize: 8,
			maxWidth: 100,
			maxHeight: 200,
			maxLines: 4,
			measure,
		});

		expect(result.lines.length).toBeGreaterThan(1);
		expect(result.truncated).toBe(false);
		for (const line of result.lines) {
			expect(line.width).toBeLessThanOrEqual(100 + 1e-6);
		}
	});

	it("reduz a fonte antes de truncar", () => {
		const result = layoutCertificateText({
			text: "Conceição de Almeida Souza e Silva Pereira",
			size: 28,
			minSize: 16,
			maxWidth: 160,
			maxHeight: 80,
			maxLines: 2,
			measure,
		});

		expect(result.size).toBeLessThan(28);
		expect(result.size).toBeGreaterThanOrEqual(16);
		expect(result.lines.length).toBeLessThanOrEqual(2);
	});

	it("trunca com reticências quando nem no mínimo cabe", () => {
		const result = layoutCertificateText({
			text: "Texto muito longo que não cabe de jeito nenhum no bloco disponível para o certificado",
			size: 20,
			minSize: 12,
			maxWidth: 70,
			maxHeight: 30,
			maxLines: 1,
			measure,
		});

		expect(result.truncated).toBe(true);
		expect(result.lines).toHaveLength(1);
		expect(result.lines[0]?.runs.at(-1)?.text.endsWith("…")).toBe(true);
	});

	it("preserva runs de negrito", () => {
		const result = layoutCertificateText({
			text: "carga de **40 horas** no evento",
			size: 16,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 100,
			maxLines: 2,
			measure,
		});
		const runs = result.lines.flatMap((line) => line.runs);
		expect(
			runs.some((run) => run.text.includes("40 horas") && run.bold),
		).toBe(true);
		expect(
			runs.some((run) => run.text.includes("carga de") && !run.bold),
		).toBe(true);
	});

	it("respeita quebras de linha explícitas", () => {
		const result = layoutCertificateText({
			text: "Primeira linha\nSegunda linha",
			size: 16,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 100,
			maxLines: 4,
			measure,
		});
		expect(result.lines).toHaveLength(2);
		expect(result.lines[0]?.runs[0]?.text).toBe("Primeira linha");
		expect(result.lines[1]?.runs[0]?.text).toBe("Segunda linha");
	});
});
