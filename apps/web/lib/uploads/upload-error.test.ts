import { describe, expect, it } from "vitest";

import { isPayloadTooLarge } from "./upload-error";

describe("isPayloadTooLarge", () => {
	it("accepts 413 regardless of the body", () => {
		expect(isPayloadTooLarge(413, "")).toBe(true);
		expect(isPayloadTooLarge(413, "qualquer coisa")).toBe(true);
	});

	it("accepts 400 with the S3/Supabase EntityTooLarge body", () => {
		expect(
			isPayloadTooLarge(
				400,
				"<Error><Code>EntityTooLarge</Code><Message>The object exceeded the maximum allowed size</Message></Error>",
			),
		).toBe(true);
	});

	it("ignores other failures", () => {
		expect(isPayloadTooLarge(500, "")).toBe(false);
		expect(
			isPayloadTooLarge(400, "<Error><Code>AccessDenied</Code></Error>"),
		).toBe(false);
		expect(isPayloadTooLarge(403, "Forbidden")).toBe(false);
	});
});
