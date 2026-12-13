// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { fontRequirementsForWeights } from "./text-measure";

describe("fontRequirementsForWeights", () => {
	it("sempre carrega o degrau de ênfase do bloco", () => {
		// O editor aplica negrito antes de o texto salvo conter `**`. Sem essa
		// face registrada, o trecho muda no seletor e não muda no desenho.
		expect(
			fontRequirementsForWeights([{ family: "Poppins", weight: 400 }]),
		).toEqual([
			{ family: "Poppins", weight: 400 },
			{ family: "Poppins", weight: 700 },
		]);
	});

	it("acrescenta as faces dos trechos com peso explícito", () => {
		expect(
			fontRequirementsForWeights([
				{ family: "Inter", weight: 400, text: "{300}leve{/}" },
			]).map((entry) => entry.weight),
		).toEqual([300, 400, 700]);
	});

	it("encaixa o peso na face que a família embarca", () => {
		expect(
			fontRequirementsForWeights([
				{
					family: "Playfair Display",
					weight: 400,
					text: "{300}leve{/}",
				},
			]).map((entry) => entry.weight),
		).toEqual([400, 700]);
	});
});
