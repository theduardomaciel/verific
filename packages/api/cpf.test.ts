import { describe, expect, it } from "vitest";

import { cpfDigits, formatCpf, isValidCpf } from "./cpf";

describe("cpfDigits", () => {
	it("keeps only digits and caps at 11", () => {
		expect(cpfDigits("123.456.789-09")).toBe("12345678909");
		expect(cpfDigits("123456789091234")).toBe("12345678909");
		expect(cpfDigits("")).toBe("");
	});
});

describe("formatCpf", () => {
	it("masks progressively while typing", () => {
		expect(formatCpf("")).toBe("");
		expect(formatCpf("123")).toBe("123");
		expect(formatCpf("1234")).toBe("123.4");
		expect(formatCpf("123456")).toBe("123.456");
		expect(formatCpf("1234567")).toBe("123.456.7");
		expect(formatCpf("123456789")).toBe("123.456.789");
		expect(formatCpf("1234567890")).toBe("123.456.789-0");
		expect(formatCpf("12345678909")).toBe("123.456.789-09");
	});

	it("accepts an already masked value", () => {
		expect(formatCpf("123.456.789-09")).toBe("123.456.789-09");
	});
});

describe("isValidCpf", () => {
	it("accepts CPFs with valid check digits", () => {
		expect(isValidCpf("12345678909")).toBe(true);
		expect(isValidCpf("123.456.789-09")).toBe(true);
		expect(isValidCpf("11144477735")).toBe(true);
	});

	it("rejects wrong check digits, repeated digits and short values", () => {
		expect(isValidCpf("12345678900")).toBe(false);
		expect(isValidCpf("11111111111")).toBe(false);
		expect(isValidCpf("1234567890")).toBe(false);
		expect(isValidCpf("")).toBe(false);
	});
});
