import { describe, expect, it } from "vitest";

import { hasMeaningfulAnswer } from "./event-answers";

describe("hasMeaningfulAnswer", () => {
	it("trata resposta vazia como não respondida", () => {
		for (const value of [null, undefined, "", "   ", [], {}]) {
			expect(hasMeaningfulAnswer(value)).toBe(false);
		}
	});

	it("trata resposta preenchida como respondida", () => {
		for (const value of ["Ana", "0", 0, 12, true, ["a"], { label: "x" }]) {
			expect(hasMeaningfulAnswer(value)).toBe(true);
		}
	});

	/**
	 * Um checkbox desmarcado é indistinguível de "nunca respondi" — e é assim
	 * que a confirmação do certificado precisa vê-lo: o campo continua
	 * preenchível por quem se inscreveu antes dele existir.
	 */
	it("conta checkbox desmarcado como não respondido", () => {
		expect(hasMeaningfulAnswer(false)).toBe(false);
	});
});
