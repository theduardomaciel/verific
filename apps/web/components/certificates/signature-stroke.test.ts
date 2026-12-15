import { describe, expect, it } from "vitest";

import { rescaleStrokes } from "./signature-stroke";

function stroke(points: [number, number][]) {
	return {
		penColor: "rgb(17, 17, 17)",
		points: points.map(([x, y]) => ({ x, y, pressure: 0.5, time: 1 })),
	};
}

describe("rescaleStrokes", () => {
	it("leva o traço na proporção da área nova", () => {
		const [scaled] = rescaleStrokes(
			[stroke([[50, 20]])],
			{ width: 200, height: 100 },
			{ width: 400, height: 300 },
		);

		expect(scaled?.points).toEqual([
			{ x: 100, y: 60, pressure: 0.5, time: 1 },
		]);
	});

	it("mantém o resto do grupo intacto", () => {
		const [scaled] = rescaleStrokes(
			[stroke([[10, 10]])],
			{ width: 100, height: 100 },
			{ width: 200, height: 100 },
		);

		expect(scaled?.penColor).toBe("rgb(17, 17, 17)");
	});

	it("não altera o traço de origem", () => {
		const original = [stroke([[10, 10]])];

		rescaleStrokes(
			original,
			{ width: 100, height: 100 },
			{ width: 200, height: 200 },
		);

		expect(original[0]?.points).toEqual([
			{ x: 10, y: 10, pressure: 0.5, time: 1 },
		]);
	});

	it("devolve o mesmo traço quando a área não tem tamanho ou não mudou", () => {
		const groups = [stroke([[10, 10]])];

		expect(
			rescaleStrokes(
				groups,
				{ width: 0, height: 0 },
				{ width: 300, height: 160 },
			),
		).toBe(groups);
		expect(
			rescaleStrokes(
				groups,
				{ width: 300, height: 160 },
				{ width: 300, height: 160 },
			),
		).toBe(groups);
	});
});
