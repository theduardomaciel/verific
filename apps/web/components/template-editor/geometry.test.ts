import { describe, expect, it } from "vitest";

import {
	moveRelRect,
	resizeRelRect,
	snapToGrid,
} from "./geometry";

describe("template-editor geometry", () => {
	it("move mantém dentro da página", () => {
		expect(moveRelRect({ x: 0.9, y: 0.9, w: 0.2, h: 0.2 }, 0.2, 0.2)).toEqual({
			x: 0.8,
			y: 0.8,
			w: 0.2,
			h: 0.2,
		});
	});

	it("resize respeita mínimo e limites", () => {
		const next = resizeRelRect(
			{ x: 0.1, y: 0.1, w: 0.3, h: 0.2 },
			"se",
			2,
			2,
			0.02,
		);
		expect(next.x).toBe(0.1);
		expect(next.w).toBeLessThanOrEqual(0.9);
		expect(next.h).toBeLessThanOrEqual(0.9);
	});

	it("snap aproxima da grade dentro da tolerância", () => {
		expect(snapToGrid(0.205, 0.02, 0.01)).toBeCloseTo(0.2);
		expect(snapToGrid(0.25, 0.02, 0.005)).toBe(0.25);
	});
});
