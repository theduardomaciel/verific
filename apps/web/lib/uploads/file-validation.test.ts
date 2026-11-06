import { describe, expect, it } from "vitest";

import {
	describeAccept,
	fileMatchesAccept,
	validateFile,
} from "./file-validation";

function file(name: string, type: string, size = 4): File {
	return new File([new Uint8Array(size)], name, { type });
}

describe("fileMatchesAccept", () => {
	it("matches mime types, wildcards and extensions", () => {
		expect(fileMatchesAccept(file("a.png", "image/png"), "image/png")).toBe(
			true,
		);
		expect(
			fileMatchesAccept(file("a.svg", "image/svg+xml"), ".svg,.pdf"),
		).toBe(true);
		expect(fileMatchesAccept(file("a.pdf", ""), ".pdf")).toBe(true);
		expect(fileMatchesAccept(file("a.png", "image/png"), "image/*")).toBe(
			true,
		);
		expect(
			fileMatchesAccept(file("a.png", "image/png"), "image/jpeg"),
		).toBe(false);
	});

	it("accepts everything when accept is empty", () => {
		expect(fileMatchesAccept(file("a.bin", ""), "")).toBe(true);
	});
});

describe("describeAccept", () => {
	it("builds a readable list", () => {
		expect(describeAccept("image/png")).toBe("PNG");
		expect(describeAccept("image/png,image/jpeg")).toBe("PNG ou JPG");
		expect(describeAccept("image/png,image/jpeg,application/pdf")).toBe(
			"PNG, JPG ou PDF",
		);
		expect(describeAccept(".png,.pdf")).toBe("PNG ou PDF");
	});
});

describe("validateFile", () => {
	it("rejects a directory-like entry", () => {
		expect(
			validateFile(file("pasta", "", 0), { accept: "image/png" }),
		).toContain("não uma pasta");
	});

	it("rejects an unsupported format with the accepted list", () => {
		expect(
			validateFile(file("arte.jpg", "image/jpeg"), {
				accept: "image/png",
			}),
		).toBe("Formato não aceito. Envie PNG.");
	});

	it("rejects files over the limit", () => {
		expect(
			validateFile(file("arte.png", "image/png", 2048), {
				accept: "image/png",
				maxBytes: 1024,
			}),
		).toContain("maior que");
	});

	it("accepts a valid file", () => {
		expect(
			validateFile(file("arte.png", "image/png", 512), {
				accept: "image/png",
				maxBytes: 1024,
			}),
		).toBeNull();
	});
});
