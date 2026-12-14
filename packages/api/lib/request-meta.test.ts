import { describe, expect, it } from "vitest";

import { clientRequestMeta } from "./request-meta";

describe("origem do acesso", () => {
	it("usa o primeiro item do x-forwarded-for", () => {
		const meta = clientRequestMeta(
			new Headers({
				"x-forwarded-for": "203.0.113.9, 70.41.3.18, 150.172.238.178",
				"user-agent": "Mozilla/5.0",
			}),
		);
		expect(meta.ip).toBe("203.0.113.9");
		expect(meta.userAgent).toBe("Mozilla/5.0");
	});

	it("cai para x-real-ip", () => {
		const meta = clientRequestMeta(
			new Headers({ "x-real-ip": "198.51.100.4" }),
		);
		expect(meta.ip).toBe("198.51.100.4");
	});

	it("devolve null sem os cabeçalhos", () => {
		const meta = clientRequestMeta(new Headers());
		expect(meta.ip).toBeNull();
		expect(meta.userAgent).toBeNull();
	});

	it("trunca User-Agent absurdo", () => {
		const meta = clientRequestMeta(
			new Headers({ "user-agent": "a".repeat(2000) }),
		);
		expect(meta.userAgent).toHaveLength(512);
	});

	it("ignora x-forwarded-for vazio", () => {
		const meta = clientRequestMeta(
			new Headers({ "x-forwarded-for": "  " }),
		);
		expect(meta.ip).toBeNull();
	});
});
