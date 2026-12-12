import { describe, expect, it } from "vitest";

import {
	evaluateSectionVisibility,
	filterVisibleFields,
	formatAnswerValue,
	getVisibleSectionIds,
	submitAnswersInput,
	validateAnswers,
	validateSectionVisibilityRule,
	type FormFieldForValidation,
} from "./schemas";

const textField: FormFieldForValidation = {
	key: "name",
	label: "Nome",
	type: "text",
	required: true,
	isVisible: true,
	isActive: true,
};

const optionalChoiceField: FormFieldForValidation = {
	key: "interests",
	label: "Interesses",
	type: "select_multiple",
	required: false,
	options: ["esporte", "musica"],
	isVisible: true,
	isActive: true,
};

const requiredSocialField: FormFieldForValidation = {
	key: "redes",
	label: "Redes",
	type: "social_links",
	required: true,
	isVisible: true,
	isActive: true,
};

describe("social_links", () => {
	it("accepts handles and normalizes to URLs", () => {
		const result = validateAnswers([requiredSocialField], {
			redes: [
				{ service: "github", value: "fulana" },
				{ service: "instagram", value: "https://instagram.com/fulana" },
			],
		});

		expect(result.success).toBe(true);
		expect(result.data).toEqual({
			redes: [
				{ service: "github", value: "https://github.com/fulana" },
				{ service: "instagram", value: "https://instagram.com/fulana" },
			],
		});
	});

	it("requires at least one entry when required", () => {
		const result = validateAnswers([requiredSocialField], { redes: [] });

		expect(result.success).toBe(false);
		expect(result.errors?.redes).toBeDefined();
	});

	it("rejects unknown services and disallowed ones", () => {
		const unknown = validateAnswers([requiredSocialField], {
			redes: [{ service: "myspace", value: "x" }],
		});
		expect(unknown.success).toBe(false);

		const restricted = validateAnswers(
			[{ ...requiredSocialField, options: ["github"] }],
			{ redes: [{ service: "instagram", value: "fulana" }] },
		);
		expect(restricted.success).toBe(false);
	});

	it("formats entries as URLs for export", () => {
		expect(
			formatAnswerValue("social_links", [
				{ service: "github", value: "https://github.com/fulana" },
				{ service: "lattes", value: "http://lattes.cnpq.br/123" },
			]),
		).toBe("https://github.com/fulana; http://lattes.cnpq.br/123");
	});
});

describe("validateAnswers", () => {
	it("accepts valid answers", () => {
		const result = validateAnswers([textField], { name: "Ada" });

		expect(result.success).toBe(true);
		expect(result.data).toEqual({ name: "Ada" });
	});

	it("reports missing required fields", () => {
		const result = validateAnswers([textField], { name: "" });

		expect(result.success).toBe(false);
		expect(result.errors?.name).toBeDefined();
	});

	it("ignores inactive or hidden fields", () => {
		const hidden = { ...textField, isVisible: false };
		const inactive = { ...textField, key: "other", isActive: false };

		const result = validateAnswers([hidden, inactive], {});

		expect(result.success).toBe(true);
		expect(result.data).toEqual({});
	});

	it("normalizes empty optional answers to undefined", () => {
		const result = validateAnswers([optionalChoiceField], {
			interests: [],
		});

		expect(result.success).toBe(true);
		expect(result.data).toEqual({ interests: undefined });
	});

	it("rejects invalid email answers", () => {
		const email = {
			key: "email",
			label: "E-mail",
			type: "email",
			required: true,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		expect(
			validateAnswers([email], { email: "not-an-email" }).success,
		).toBe(false);
		expect(
			validateAnswers([email], { email: "ada@example.com" }).success,
		).toBe(true);
	});

	it("rejects invalid CPF answers", () => {
		const cpf = {
			key: "cpf",
			label: "CPF",
			type: "cpf",
			required: true,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		// Máscara não atrapalha: os dígitos são extraídos antes da conferência.
		expect(validateAnswers([cpf], { cpf: "12345678909" }).success).toBe(
			true,
		);
		expect(validateAnswers([cpf], { cpf: "123.456.789-09" }).success).toBe(
			true,
		);
		expect(validateAnswers([cpf], { cpf: "12345678900" }).success).toBe(
			false,
		);
		// Passa nos dígitos verificadores, mas não é um CPF.
		expect(validateAnswers([cpf], { cpf: "11111111111" }).success).toBe(
			false,
		);
		// Obrigatório: vazio é "Obrigatório", não "CPF inválido".
		expect(validateAnswers([cpf], { cpf: "" }).errors?.cpf).toEqual([
			"Obrigatório",
		]);
	});

	it("rejects unknown options when allowOther is off", () => {
		const single = {
			key: "color",
			label: "Cor",
			type: "select_single",
			required: true,
			options: ["azul", "verde"],
			allowOther: false,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		expect(validateAnswers([single], { color: "azul" }).success).toBe(true);
		expect(validateAnswers([single], { color: "roxo" }).success).toBe(
			false,
		);
	});

	it("accepts custom text as-is when allowOther is on", () => {
		const single = {
			key: "color",
			label: "Cor",
			type: "select_single",
			required: true,
			options: ["azul", "verde"],
			allowOther: true,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		const ok = validateAnswers([single], { color: "roxo" });
		expect(ok.success).toBe(true);
		expect(ok.data).toEqual({ color: "roxo" });

		// Empty/whitespace custom text is invalid on required fields…
		expect(validateAnswers([single], { color: "" }).success).toBe(false);
		expect(validateAnswers([single], { color: "   " }).success).toBe(false);

		// …and capped at 200 chars.
		expect(
			validateAnswers([single], { color: "x".repeat(201) }).success,
		).toBe(false);
		expect(
			validateAnswers([single], { color: "x".repeat(200) }).success,
		).toBe(true);
	});

	it("counts Outro as one selection in select_multiple", () => {
		const multi = {
			key: "diet",
			label: "Dieta",
			type: "select_multiple",
			required: true,
			options: ["vegana", "vegetariana"],
			allowOther: true,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		const ok = validateAnswers([multi], { diet: ["vegana", "frugívora"] });
		expect(ok.success).toBe(true);
		expect(ok.data).toEqual({ diet: ["vegana", "frugívora"] });
		expect(validateAnswers([multi], { diet: [] }).success).toBe(false);
	});
});

describe("formatAnswerValue", () => {
	it("formats lists, booleans and dates", () => {
		expect(formatAnswerValue("select_multiple", ["a", "b"])).toBe("a; b");
		expect(formatAnswerValue("checkbox", true)).toBe("Sim");
		expect(formatAnswerValue("checkbox", false)).toBe("Não");
		expect(formatAnswerValue("date", "2026-04-12")).toBe("2026-04-12");
	});

	it("masks CPF answers for display", () => {
		expect(formatAnswerValue("cpf", "12345678909")).toBe("123.456.789-09");
	});

	it("returns an empty string for empty values", () => {
		expect(formatAnswerValue("text", null)).toBe("");
		expect(formatAnswerValue("text", undefined)).toBe("");
		expect(formatAnswerValue("text", "")).toBe("");
	});

	it("serializes an unexpected object instead of [object Object]", () => {
		expect(formatAnswerValue("text", { a: 1 })).toBe('{"a":1}');
	});
});

describe("radio_group", () => {
	it("validates like select_single", () => {
		const radio = {
			key: "modality",
			label: "Modalidade",
			type: "radio_group",
			required: true,
			options: ["presencial", "online"],
			allowOther: false,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		expect(validateAnswers([radio], { modality: "online" }).success).toBe(
			true,
		);
		expect(validateAnswers([radio], { modality: "hibrido" }).success).toBe(
			false,
		);
	});

	it("accepts custom text when allowOther is on", () => {
		const radio = {
			key: "modality",
			label: "Modalidade",
			type: "radio_group",
			required: false,
			options: ["presencial", "online"],
			allowOther: true,
			isVisible: true,
			isActive: true,
		} satisfies FormFieldForValidation;

		expect(validateAnswers([radio], { modality: "hibrido" }).success).toBe(
			true,
		);
	});
});

describe("evaluateSectionVisibility", () => {
	it("treats missing rule as visible", () => {
		expect(evaluateSectionVisibility(null, undefined)).toBe(true);
		expect(evaluateSectionVisibility(undefined, "x")).toBe(true);
	});

	it("evaluates checkbox operators", () => {
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "is_checked" },
				true,
			),
		).toBe(true);
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "is_checked" },
				false,
			),
		).toBe(false);
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "is_not_checked" },
				false,
			),
		).toBe(true);
	});

	it("evaluates equals and includes operators", () => {
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "equals", values: ["a", "b"] },
				"b",
			),
		).toBe(true);
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "equals", values: ["a"] },
				"c",
			),
		).toBe(false);
		expect(
			evaluateSectionVisibility(
				{ sourceFieldId: "f", operator: "includes_any", values: ["a"] },
				["a", "b"],
			),
		).toBe(true);
		expect(
			evaluateSectionVisibility(
				{
					sourceFieldId: "f",
					operator: "includes_all",
					values: ["a", "b"],
				},
				["a"],
			),
		).toBe(false);
		expect(
			evaluateSectionVisibility(
				{
					sourceFieldId: "f",
					operator: "includes_all",
					values: ["a", "b"],
				},
				["a", "b", "c"],
			),
		).toBe(true);
	});
});

describe("conditional validation", () => {
	const trigger = {
		id: "f1",
		key: "hosting",
		label: "Hospedagem",
		type: "select_single",
		required: true,
		options: ["sim", "nao"],
		isVisible: true,
		isActive: true,
		sectionId: "s1",
	} satisfies FormFieldForValidation;
	const conditionalField = {
		id: "f2",
		key: "restriction",
		label: "Restrição",
		type: "text",
		required: true,
		isVisible: true,
		isActive: true,
		sectionId: "s2",
	} satisfies FormFieldForValidation;
	const sections = [
		{ id: "s1", visibilityRule: null },
		{
			id: "s2",
			visibilityRule: {
				sourceFieldId: "f1",
				operator: "equals" as const,
				values: ["sim"],
			},
		},
	];

	it("ignores required fields in hidden sections", () => {
		const result = validateAnswers(
			[trigger, conditionalField],
			{ hosting: "nao" },
			sections,
		);
		expect(result.success).toBe(true);
	});

	it("requires fields in visible sections", () => {
		const result = validateAnswers(
			[trigger, conditionalField],
			{ hosting: "sim" },
			sections,
		);
		expect(result.success).toBe(false);
		expect(result.errors?.restriction).toBeDefined();
	});

	it("strips spoofed hidden answers", () => {
		const result = validateAnswers(
			[trigger, conditionalField],
			{ hosting: "nao", restriction: "x" },
			sections,
		);
		expect(result.success).toBe(true);
		expect(result.data).toEqual({ hosting: "nao" });
	});

	it("resolves visibility by field id", () => {
		const ids = getVisibleSectionIds(
			sections,
			[trigger, conditionalField],
			{ hosting: "sim" },
		);
		expect(ids.has("s2")).toBe(true);
		const hidden = getVisibleSectionIds(
			sections,
			[trigger, conditionalField],
			{ hosting: "nao" },
		);
		expect(hidden.has("s2")).toBe(false);
	});

	it("filters fields by visibility", () => {
		const visible = filterVisibleFields(
			[trigger, conditionalField],
			sections,
			{ hosting: "nao" },
		);
		expect(visible.map((f) => f.key)).toEqual(["hosting"]);
	});
});

describe("validateSectionVisibilityRule", () => {
	it("rejects self-reference", () => {
		const err = validateSectionVisibilityRule({
			rule: { sourceFieldId: "f1", operator: "equals", values: ["a"] },
			sourceField: { id: "f1", type: "select_single", options: ["a"] },
			sectionId: "s2",
			sourceSectionId: "s2",
		});
		expect(err).toMatch(/mesma/);
	});

	it("rejects wrong operator for type", () => {
		const err = validateSectionVisibilityRule({
			rule: { sourceFieldId: "f1", operator: "equals", values: ["a"] },
			sourceField: { id: "f1", type: "checkbox", options: null },
			sectionId: "s2",
			sourceSectionId: "s1",
		});
		expect(err).toBeDefined();
	});

	it("accepts valid rules", () => {
		const err = validateSectionVisibilityRule({
			rule: { sourceFieldId: "f1", operator: "is_checked" },
			sourceField: { id: "f1", type: "checkbox", options: null },
			sectionId: "s2",
			sourceSectionId: "s1",
		});
		expect(err).toBeNull();
	});
});

describe("respostas de data", () => {
	const birthField = {
		key: "data_de_nascimento",
		label: "Data de nascimento",
		type: "date",
		required: true,
		isVisible: true,
		isActive: true,
	} satisfies FormFieldForValidation;

	it("circulam como dia, não como Date", () => {
		const input = (value: unknown) =>
			submitAnswersInput.safeParse({
				projectId: "11111111-1111-4111-8111-111111111111",
				name: "Fulana de Tal",
				answers: { data_de_nascimento: value },
			}).success;

		expect(input("2004-03-16")).toBe(true);
		expect(input(new Date("2004-03-16T12:00:00"))).toBe(false);
	});

	it("aceitam só dias que existem", () => {
		const valid = (value: string) =>
			validateAnswers([birthField], { data_de_nascimento: value })
				.success;

		expect(valid("2004-03-16")).toBe(true);
		expect(valid("2026-02-31")).toBe(false);
		expect(valid("16/03/2004")).toBe(false);
	});
});

describe("campos de número e data vazios", () => {
	const field = (
		key: string,
		type: FormFieldForValidation["type"],
		required: boolean,
	): FormFieldForValidation => ({
		key,
		label: key,
		type,
		required,
		isVisible: true,
		isActive: true,
	});

	it("trata vazio como sem resposta quando é opcional", () => {
		const result = validateAnswers(
			[field("idade", "number", false), field("nasc", "date", false)],
			{ idade: "", nasc: "" },
		);

		expect(result).toEqual({ success: true, data: {} });
	});

	it("não aceita vazio como 0 quando é obrigatório", () => {
		const result = validateAnswers([field("idade", "number", true)], {
			idade: "",
		});

		expect(result.errors).toEqual({ idade: ["Informe um número."] });
	});
});

describe("regra de seção sobre campo fora da lista", () => {
	const sections = [
		{ id: "s1" },
		{
			id: "s2",
			visibilityRule: {
				sourceFieldId: "f-estudante",
				operator: "is_checked" as const,
			},
		},
	];
	const curso = { id: "f-curso", key: "curso", sectionId: "s2" };
	const ruleFields = [{ id: "f-estudante", key: "estudante" }, curso];

	it("usa os campos da regra para decidir a seção", () => {
		expect(
			filterVisibleFields(
				[curso],
				sections,
				{ estudante: false },
				ruleFields,
			),
		).toEqual([]);
		expect(
			filterVisibleFields(
				[curso],
				sections,
				{ estudante: true },
				ruleFields,
			),
		).toEqual([curso]);
	});
});
