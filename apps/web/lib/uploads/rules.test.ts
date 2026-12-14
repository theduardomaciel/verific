import { describe, expect, it } from "vitest";

import { formatBytes, maxSourceUploadBytes, uploadAccept } from "./rules";

describe("upload rules", () => {
	it("accepts SVG for badge artwork even though the server stores a raster", () => {
		expect(uploadAccept("badge-artwork")).toContain(".svg");
		expect(uploadAccept("badge-artwork")).toContain("application/pdf");
		expect(uploadAccept("certificate-artwork")).not.toContain(".svg");
	});

	it("only caps the source size for passthrough purposes", () => {
		expect(maxSourceUploadBytes("signature-artwork")).toBe(2 * 1024 * 1024);
		expect(maxSourceUploadBytes("event-logo")).toBeUndefined();
	});

	it("formats bytes in pt-BR", () => {
		expect(formatBytes(512)).toBe("512 B");
		expect(formatBytes(2048)).toBe("2 KB");
		expect(formatBytes(5 * 1024 * 1024)).toBe("5 MB");
	});
});
