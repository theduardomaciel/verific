import { describe, expect, it } from "vitest";

import {
	isSensitivePublicField,
	maskPublicFieldValue,
	publicFieldMask,
	publicFieldMode,
	setPublicFieldMode,
} from "./certificate-public-fields";

const EMPTY_PUBLIC_PAGE = {
	nameMode: "full" as const,
	allowedFormFieldKeys: [],
	maskedFormFieldKeys: [],
};

describe("isSensitivePublicField", () => {
	it("reconhece documentos e contato pela chave ou pelo rótulo", () => {
		for (const label of [
			"CPF",
			"RG",
			"CNPJ",
			"Documento de identidade",
			"Passaporte",
			"Telefone",
			"Celular",
			"WhatsApp",
			"E-mail",
			"Data de nascimento",
			"Endereço",
			"CEP",
			"Título de eleitor",
		]) {
			expect(isSensitivePublicField({ key: "campo", label })).toBe(true);
		}
		expect(isSensitivePublicField({ key: "cpf", label: null })).toBe(true);
		expect(isSensitivePublicField({ key: "data_nascimento" })).toBe(true);
	});

	it("não confunde palavras que só contêm o radical", () => {
		for (const label of ["Curso", "Instituição", "Cargo", "Suspensão"]) {
			expect(isSensitivePublicField({ key: "campo", label })).toBe(false);
		}
		expect(isSensitivePublicField({ key: "curso" })).toBe(false);
	});
});

describe("publicFieldMode", () => {
	const page = {
		...EMPTY_PUBLIC_PAGE,
		allowedFormFieldKeys: ["curso", "cpf"],
		maskedFormFieldKeys: ["cpf"],
	};

	it("fora da lista o campo não aparece", () => {
		expect(publicFieldMode(page, "instituicao", { sensitive: false })).toBe(
			"hidden",
		);
	});

	it("respeita o que o organizador escolheu", () => {
		expect(publicFieldMode(page, "curso", { sensitive: false })).toBe(
			"full",
		);
		expect(publicFieldMode(page, "cpf", { sensitive: true })).toBe(
			"masked",
		);
	});

	it("campo sensível nunca vai inteiro, mesmo marcado como completo", () => {
		expect(
			publicFieldMode({ ...page, maskedFormFieldKeys: [] }, "cpf", {
				sensitive: true,
			}),
		).toBe("masked");
	});

	it("campo sensível pode ficar oculto", () => {
		expect(
			publicFieldMode(
				{ ...page, allowedFormFieldKeys: ["curso"] },
				"cpf",
				{ sensitive: true },
			),
		).toBe("hidden");
	});
});

describe("setPublicFieldMode", () => {
	it("mantém as duas listas coerentes", () => {
		const masked = setPublicFieldMode(EMPTY_PUBLIC_PAGE, "cpf", "masked");
		expect(masked.allowedFormFieldKeys).toEqual(["cpf"]);
		expect(masked.maskedFormFieldKeys).toEqual(["cpf"]);

		const full = setPublicFieldMode(masked, "cpf", "full");
		expect(full.allowedFormFieldKeys).toEqual(["cpf"]);
		expect(full.maskedFormFieldKeys).toEqual([]);

		const hidden = setPublicFieldMode(full, "cpf", "hidden");
		expect(hidden.allowedFormFieldKeys).toEqual([]);
		expect(hidden.maskedFormFieldKeys).toEqual([]);
	});

	it("não repete a chave ao trocar de modo", () => {
		const once = setPublicFieldMode(EMPTY_PUBLIC_PAGE, "cpf", "masked");
		const twice = setPublicFieldMode(once, "cpf", "masked");

		expect(twice.allowedFormFieldKeys).toEqual(["cpf"]);
		expect(twice.maskedFormFieldKeys).toEqual(["cpf"]);
	});
});

describe("publicFieldMask", () => {
	it("documento tem regra própria", () => {
		expect(publicFieldMask({ key: "cpf" })).toBe("cpf");
		expect(publicFieldMask({ key: "campo", label: "CPF" })).toBe("cpf");
		expect(publicFieldMask({ key: "rg" })).toBe("rg");
		expect(publicFieldMask({ key: "campo", label: "RG" })).toBe("rg");
		expect(publicFieldMask({ key: "documento" })).toBe("rg");
		expect(publicFieldMask({ key: "email" })).toBe("email");
		expect(publicFieldMask({ key: "campo", label: "E-mail" })).toBe(
			"email",
		);
		expect(publicFieldMask({ key: "campo", label: "Telefone" })).toBe(
			"generic",
		);
		expect(publicFieldMask({ key: "curso" })).toBe("generic");
	});
});

describe("maskPublicFieldValue", () => {
	it("CPF guarda só os dígitos centrais", () => {
		expect(maskPublicFieldValue("123.456.789-01", { key: "cpf" })).toBe(
			"***.456.789-**",
		);
		expect(maskPublicFieldValue("12345678901", { key: "cpf" })).toBe(
			"***.456.789-**",
		);
	});

	it("RG some o começo e o dígito verificador", () => {
		expect(maskPublicFieldValue("12.345.678-9", { key: "rg" })).toBe(
			"**.345.678-*",
		);
		// Sem pontuação, o último dígito ainda é tratado como verificador: cobrir
		// um dígito a mais é melhor que deixar o verificador de pé.
		expect(maskPublicFieldValue("12345678", { key: "rg" })).toBe(
			"**.345.67-*",
		);
	});

	it("mantém o órgão emissor do RG", () => {
		expect(maskPublicFieldValue("SSP-SP 12.345.678-9", { key: "rg" })).toBe(
			"SSP-SP-**.345.678-*",
		);
	});

	it("campo de documento com 11 dígitos é tratado como CPF", () => {
		expect(
			maskPublicFieldValue("123.456.789-01", { key: "documento" }),
		).toBe("***.456.789-**");
	});

	it("CPF que não tem 11 dígitos cai na regra genérica", () => {
		expect(maskPublicFieldValue("12345", { key: "cpf" })).toBe("***45");
	});

	it("e-mail guarda só o domínio", () => {
		expect(
			maskPublicFieldValue("ana.paula@example.com", { key: "email" }),
		).toBe("***@example.com");
	});

	it("nos demais campos ficam as duas últimas letras ou dígitos", () => {
		expect(maskPublicFieldValue("(82) 99999-1234")).toBe("(**) *****-**34");
		expect(maskPublicFieldValue("12/03/1990")).toBe("**/**/**90");
		expect(maskPublicFieldValue("UFAL")).toBe("**AL");
	});

	it("cobre por inteiro o que é curto demais", () => {
		expect(maskPublicFieldValue("abc")).toBe("***");
		expect(maskPublicFieldValue("")).toBe("");
		expect(maskPublicFieldValue("   ")).toBe("");
	});
});
