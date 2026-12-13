import { describe, expect, it } from "vitest";

import { weightLabel } from "./weight-labels";

describe("weightLabel", () => {
	it("mostra o número com o nome da face", () => {
		expect(weightLabel(600)).toBe("600 · SemiBold");
		expect(weightLabel(400)).toBe("400 · Regular");
	});

	it("peso fora da escala fica só com o número", () => {
		expect(weightLabel(550)).toBe("550");
	});
});
