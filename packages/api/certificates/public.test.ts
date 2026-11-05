import { describe, expect, it } from "vitest";

import { maskCertificateName } from "./public";

describe("maskCertificateName", () => {
	it("mantém o primeiro nome e iniciais", () => {
		expect(maskCertificateName("João da Silva")).toBe("João S.");
		expect(maskCertificateName("Maria Aparecida dos Santos")).toBe(
			"Maria A. S.",
		);
	});

	it("lida com nome único e vazio", () => {
		expect(maskCertificateName("João")).toBe("João");
		expect(maskCertificateName("  ")).toBe("");
	});
});
