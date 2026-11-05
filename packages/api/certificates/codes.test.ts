import { describe, expect, it } from "vitest";

import {
	CERTIFICATE_CODE_ALPHABET,
	generateCertificateCode,
	groupCertificateCode,
	normalizeCertificateCode,
} from "./codes";

describe("certificate codes", () => {
	it("gera 12 caracteres sem ambíguos", () => {
		for (let index = 0; index < 50; index++) {
			const code = generateCertificateCode();
			expect(code).toHaveLength(12);
			expect(code).toMatch(
				new RegExp(`^[${CERTIFICATE_CODE_ALPHABET}]+$`),
			);
			expect(code).not.toMatch(/[O0I1]/);
		}
	});

	it("normaliza e agrupa", () => {
		expect(normalizeCertificateCode("abcd-efgh jklm")).toBe("ABCDEFGHJKLM");
		expect(groupCertificateCode("ABCDEFGHJKLM")).toBe("ABCD-EFGH-JKLM");
	});

	it("rejeita código curto ou com caractere inválido", () => {
		expect(normalizeCertificateCode("ABC")).toBeNull();
		expect(normalizeCertificateCode("ABCD-EFGH-JK0M")).toBeNull();
	});
});
