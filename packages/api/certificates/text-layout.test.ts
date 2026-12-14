import { describe, expect, it } from "vitest";

import {
	collectTextWeights,
	estimateFontSizeForBox,
	layoutCertificateText,
	parseRichRuns,
	resolveRunWeight,
} from "./text-layout";

/**
 * Medidor determinístico: 0.5em por caractere, e 0.55em a partir do peso 600
 * (o mesmo corte que o navegador usa para chamar uma face de "negrito").
 */
function measure(text: string, weight: number, size: number): number {
	return text.length * size * (weight >= 600 ? 0.55 : 0.5);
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

	it("aplica folga horizontal para não cortar o último glifo", () => {
		const maxWidth = 120;
		const result = layoutCertificateText({
			text: "Palavra ".repeat(20).trim(),
			size: 16,
			minSize: 8,
			maxWidth,
			maxHeight: 400,
			maxLines: 8,
			measure,
		});
		for (const line of result.lines) {
			expect(line.width).toBeLessThanOrEqual(maxWidth - 0.75 + 1e-6);
		}
	});

	it("modo ellipsis para no tamanho mínimo e trunca", () => {
		const result = layoutCertificateText({
			text: "Texto muito longo que não cabe de jeito nenhum no bloco",
			size: 28,
			minSize: 12,
			maxWidth: 90,
			maxHeight: 40,
			maxLines: 1,
			overflow: "ellipsis",
			measure,
		});
		expect(result.size).toBeGreaterThanOrEqual(12);
		expect(result.truncated).toBe(true);
	});

	it("modo shrink reduz abaixo do mínimo até caber", () => {
		const result = layoutCertificateText({
			text: "Texto longo demais para caber",
			size: 28,
			minSize: 12,
			maxWidth: 90,
			maxHeight: 40,
			maxLines: 1,
			overflow: "shrink",
			measure,
		});
		expect(result.size).toBeLessThan(12);
		expect(result.size).toBeGreaterThanOrEqual(4);
		expect(result.truncated).toBe(false);
	});

	it("mantém o espaçamento de linha constante para o mesmo tamanho", () => {
		const sizes = [10, 30, 60, 90, 120];
		for (const maxWidth of sizes) {
			const result = layoutCertificateText({
				text: "Uma frase de teste com várias palavras para quebrar",
				size: 14,
				minSize: 8,
				maxWidth,
				maxHeight: 400,
				maxLines: 8,
				lineHeight: 1.3,
				measure,
			});
			expect(result.lineHeight).toBe(1.3);
			expect(result.size).toBeLessThanOrEqual(14);
		}
	});

	it("quebra palavra longa sem espaços em vez de encolher o bloco", () => {
		const result = layoutCertificateText({
			text: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
			size: 16,
			minSize: 8,
			maxWidth: 100,
			maxHeight: 400,
			maxLines: 8,
			measure,
		});
		// Sem a quebra dura, o layout encolheria para 8 antes de truncar.
		expect(result.size).toBe(16);
		expect(result.truncated).toBe(false);
		expect(result.lines.length).toBeGreaterThan(1);
		for (const line of result.lines) {
			expect(line.width).toBeLessThanOrEqual(100 + 1e-6);
		}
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

	it("preserva sublinhado, riscado e aninhamento", () => {
		const result = layoutCertificateText({
			text: "texto __importante__ e ~~antigo~~ com **__destaque__**",
			size: 16,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 100,
			maxLines: 2,
			measure,
		});
		const runs = result.lines.flatMap((line) => line.runs);
		expect(
			runs.some(
				(run) => run.text.includes("importante") && run.underline,
			),
		).toBe(true);
		expect(
			runs.some((run) => run.text.includes("antigo") && run.strike),
		).toBe(true);
		expect(
			runs.some(
				(run) =>
					run.text.includes("destaque") && run.bold && run.underline,
			),
		).toBe(true);
	});

	it("preserva itálico, inclusive combinado", () => {
		const result = layoutCertificateText({
			text: "texto ^^itálico^^ e **^^os dois^^**",
			size: 16,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 100,
			maxLines: 2,
			measure,
		});
		const runs = result.lines.flatMap((line) => line.runs);
		expect(
			runs.some((run) => run.text.includes("itálico") && run.italic),
		).toBe(true);
		expect(
			runs.some(
				(run) => run.text.includes("os dois") && run.italic && run.bold,
			),
		).toBe(true);
	});

	it("não inventa espaço entre trechos sem espaço", () => {
		const result = layoutCertificateText({
			text: "**Com**putação ^^engenharia^^!",
			size: 16,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 100,
			maxLines: 1,
			measure,
		});
		const text = result.lines
			.flatMap((line) => line.runs)
			.map((run) => run.text)
			.join("");
		expect(text).toBe("Computação engenharia!");
	});

	it("estima a fonte que preenche a altura da caixa", () => {
		const size = estimateFontSizeForBox({
			text: "A",
			maxWidth: 500,
			maxHeight: 100,
			lineHeight: 1.3,
			ascent: 1.05,
			descent: 0.35,
			minSize: 4,
			maxSize: 144,
			measure,
		});
		expect(size).toBeCloseTo(100 / 1.4, 0);
	});

	it("estima fonte sem reticências para texto longo", () => {
		const text =
			"O Instituto de Computação da Universidade Federal de Alagoas concede certificados de participação.";
		const maxWidth = 300;
		const maxHeight = 80;
		const size = estimateFontSizeForBox({
			text,
			maxWidth,
			maxHeight,
			lineHeight: 1.3,
			ascent: 1.05,
			descent: 0.35,
			minSize: 4,
			maxSize: 144,
			measure,
		});
		const fitted = layoutCertificateText({
			text,
			size,
			minSize: size,
			maxWidth,
			maxHeight,
			maxLines: null,
			lineHeight: 1.3,
			ascent: 1.05,
			descent: 0.35,
			measure,
		});
		expect(fitted.truncated).toBe(false);
		const height = ((fitted.lines.length - 1) * 1.3 + 1.4) * size;
		expect(height).toBeLessThanOrEqual(maxHeight + 1e-6);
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

	it("inclui ascent/descent da fonte na altura de uma linha", () => {
		const base = {
			text: "Uma linha",
			size: 20,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 27,
			maxLines: 1,
			lineHeight: 1.3,
			measure,
		};
		// Sem métricas: 1 * 20 * 1.3 = 26pt, cabe em 27pt.
		expect(layoutCertificateText(base).size).toBe(20);
		// Com métricas: (1.05 + 0.35) * 20 = 28pt, precisa reduzir.
		const withMetrics = layoutCertificateText({
			...base,
			ascent: 1.05,
			descent: 0.35,
		});
		expect(withMetrics.size).toBeLessThan(20);
		expect(withMetrics.size).toBeGreaterThan(18);
		expect(withMetrics.size).toBeLessThanOrEqual(27 / 1.4);
	});

	it("inclui ascent/descent apenas nas pontas do bloco de várias linhas", () => {
		const base = {
			text: "Primeira linha\nSegunda linha",
			size: 10,
			minSize: 8,
			maxWidth: 500,
			maxHeight: 24,
			maxLines: 2,
			lineHeight: 1.2,
			measure,
		};
		// Sem métricas: 2 * 10 * 1.2 = 24pt, cabe exatamente.
		expect(layoutCertificateText(base).size).toBe(10);
		// Com métricas: (1 * 1.2 + 1.05 + 0.35) * 10 = 26pt.
		const withMetrics = layoutCertificateText({
			...base,
			ascent: 1.05,
			descent: 0.35,
		});
		expect(withMetrics.size).toBeLessThan(10);
		expect(withMetrics.lines).toHaveLength(2);
	});

	it("nunca devolve linha mais larga que a caixa, mesmo estreita", () => {
		const maxWidth = 180;
		const result = layoutCertificateText({
			text: "O Instituto de Computação da Universidade Federal de Alagoas concede o certificado de participação a todas as pessoas",
			size: 10,
			minSize: 10,
			maxWidth,
			maxHeight: 200,
			maxLines: 5,
			measure,
		});
		for (const line of result.lines) {
			expect(line.width).toBeLessThanOrEqual(maxWidth - 0.75 + 1e-6);
		}
	});

	it("sem limite de linhas, a altura da caixa decide", () => {
		const result = layoutCertificateText({
			text: "a\nb\nc\nd\ne\nf",
			size: 10,
			minSize: 10,
			maxWidth: 200,
			maxHeight: 1000,
			maxLines: null,
			measure,
		});
		expect(result.lines).toHaveLength(6);
		expect(result.truncated).toBe(false);
	});
});

describe("peso explícito", () => {
	it("lê o token `{600}` e mantém o resto do texto", () => {
		const runs = parseRichRuns("a {300}b{/} c");
		expect(runs.map((run) => [run.text, run.weight ?? null])).toEqual([
			["a ", null],
			["b", 300],
			[" c", null],
		]);
	});

	it("`**` continua relativo ao peso do bloco", () => {
		expect(resolveRunWeight({ bold: true }, 300)).toBe(700);
		expect(resolveRunWeight({ bold: true }, 700)).toBe(900);
		expect(resolveRunWeight({ weight: 500, bold: true }, 300)).toBe(500);
		expect(resolveRunWeight({}, 400)).toBe(400);
	});

	it("token sem fechamento vira texto literal", () => {
		// Como o `**` sem par: o token fica no texto e nada é aplicado.
		const runs = parseRichRuns("{600}sem fim");
		expect(runs.map((run) => run.text).join("")).toBe("{600}sem fim");
		expect(runs.every((run) => run.weight === undefined)).toBe(true);
	});

	it("mede e imprime cada trecho com o peso pedido", () => {
		const seen: number[] = [];
		const measure = (text: string, weight: number, size: number) => {
			seen.push(weight);
			return text.length * size * (weight >= 600 ? 0.55 : 0.5);
		};
		const result = layoutCertificateText({
			text: "{300}leve{/} **forte**",
			weight: 400,
			size: 20,
			minSize: 8,
			maxWidth: 400,
			maxHeight: 200,
			maxLines: 2,
			measure,
		});
		expect(seen).toContain(300);
		expect(seen).toContain(700);
		expect(
			result.lines.flatMap((line) =>
				line.runs
					.filter((run) => run.text.trim().length > 0)
					.map((run) => run.weight),
			),
		).toEqual([300, 700]);
	});

	it("lista as faces que o texto precisa", () => {
		expect(collectTextWeights("a {300}b{/} c", 400)).toEqual([300, 400]);
		expect(collectTextWeights("**negrito**", 400)).toEqual([400, 700]);
	});
});
