import { describe, expect, it } from "vitest";

import { maskCertificateName, publicFormFields } from "./public";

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

const snapshotFields = {
	curso: { label: "Curso", value: "Ciência da Computação" },
	cpf: { label: "CPF", value: "123.456.789-01" },
	rg: { label: "RG", value: "12.345.678-9" },
	instituicao: { label: "Instituição", value: "UFAL" },
};

const EMPTY_PUBLIC_PAGE = {
	nameMode: "full" as const,
	allowedFormFieldKeys: [] as string[],
	maskedFormFieldKeys: [] as string[],
};

describe("publicFormFields", () => {
	it("não devolve nada sem liberação", () => {
		expect(publicFormFields(snapshotFields, EMPTY_PUBLIC_PAGE)).toEqual({});
	});

	it("devolve inteiro o campo comum liberado", () => {
		const fields = publicFormFields(snapshotFields, {
			...EMPTY_PUBLIC_PAGE,
			allowedFormFieldKeys: ["curso"],
		});

		expect(fields.curso).toEqual({
			label: "Curso",
			value: "Ciência da Computação",
		});
		expect(fields.instituicao).toBeUndefined();
	});

	it("mascara o campo que a organização pediu para mascarar", () => {
		const fields = publicFormFields(snapshotFields, {
			...EMPTY_PUBLIC_PAGE,
			allowedFormFieldKeys: ["instituicao"],
			maskedFormFieldKeys: ["instituicao"],
		});

		expect(fields.instituicao?.value).toBe("**AL");
	});

	it("não entrega o CPF inteiro nem marcado como completo", () => {
		const fields = publicFormFields(snapshotFields, {
			...EMPTY_PUBLIC_PAGE,
			allowedFormFieldKeys: ["cpf"],
		});

		// Regra dos dígitos centrais: o começo e os verificadores somem.
		expect(fields.cpf?.value).toBe("***.456.789-**");
		expect(JSON.stringify(fields)).not.toContain("123.456");
	});

	it("não entrega o começo nem o verificador do RG", () => {
		const fields = publicFormFields(snapshotFields, {
			...EMPTY_PUBLIC_PAGE,
			allowedFormFieldKeys: ["rg"],
		});

		expect(fields.rg?.value).toBe("**.345.678-*");
	});
});
