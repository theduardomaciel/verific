import { describe, expect, it } from "vitest";

import { canCorrectInConfirmation } from "./confirmation";

const base = {
	key: "curso",
	isVisible: true,
	answered: true,
	editableFieldKeys: [] as string[],
};

describe("canCorrectInConfirmation", () => {
	it("bloqueia o campo já respondido que a organização não liberou", () => {
		expect(canCorrectInConfirmation(base)).toBe(false);
	});

	it("libera o campo que a organização marcou", () => {
		expect(
			canCorrectInConfirmation({ ...base, editableFieldKeys: ["curso"] }),
		).toBe(true);
	});

	/**
	 * Campo criado depois da inscrição: não há outro lugar para respondê-lo, e
	 * um obrigatório sem resposta travaria a emissão de todo mundo.
	 */
	it("libera o campo ainda sem resposta mesmo fora da lista", () => {
		expect(canCorrectInConfirmation({ ...base, answered: false })).toBe(
			true,
		);
	});

	it("nunca libera o campo invisível", () => {
		expect(
			canCorrectInConfirmation({
				...base,
				isVisible: false,
				answered: false,
				editableFieldKeys: ["curso"],
			}),
		).toBe(false);
	});

	it("compara pela chave, não pelo rótulo", () => {
		expect(
			canCorrectInConfirmation({
				...base,
				editableFieldKeys: ["instituicao"],
			}),
		).toBe(false);
	});
});
