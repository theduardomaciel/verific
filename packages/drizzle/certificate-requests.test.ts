import { describe, expect, it } from "vitest";

import {
	certificateRequestReasonSchema,
	certificateRequestStatusSchema,
	requestMessageRequired,
} from "./certificate-requests";

describe("certificate requests", () => {
	it("aceita os motivos conhecidos e recusa o resto", () => {
		expect(certificateRequestReasonSchema.parse("missing_activity")).toBe(
			"missing_activity",
		);
		expect(certificateRequestReasonSchema.parse("wrong_hours")).toBe(
			"wrong_hours",
		);
		expect(certificateRequestReasonSchema.safeParse("outro").success).toBe(
			false,
		);
		expect(certificateRequestStatusSchema.parse("dismissed")).toBe(
			"dismissed",
		);
		expect(certificateRequestStatusSchema.safeParse("open ").success).toBe(
			false,
		);
	});

	/**
	 * Apontar a atividade já diz o que revisar; nos outros motivos a mensagem é
	 * o único conteúdo que o organizador tem para trabalhar.
	 */
	it("só dispensa a mensagem quando há atividade apontada", () => {
		expect(requestMessageRequired("missing_activity")).toBe(false);
		expect(requestMessageRequired("wrong_hours")).toBe(true);
		expect(requestMessageRequired("other")).toBe(true);
	});
});
