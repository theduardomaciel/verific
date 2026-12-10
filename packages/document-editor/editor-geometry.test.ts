import { describe, expect, it } from "vitest";

import {
	alignRects,
	moveRelRect,
	rectFromPoints,
	rectsInMarquee,
	rectsIntersect,
	resizeRect,
	resizeRelRect,
	snapRelRect,
	snapRelRects,
	snapToGrid,
	unionRects,
} from "./editor-geometry";

describe("template-editor geometry", () => {
	it("move mantém dentro da página", () => {
		expect(
			moveRelRect({ x: 0.9, y: 0.9, w: 0.2, h: 0.2 }, 0.2, 0.2),
		).toEqual({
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

	it("resize com aspect mantém a proporção e ancora no canto oposto", () => {
		const next = resizeRelRect(
			{ x: 0.3, y: 0.3, w: 0.2, h: 0.2 },
			"nw",
			-0.1,
			0,
			0.02,
			{ aspect: 1 },
		);
		expect(next.w).toBeCloseTo(0.3);
		expect(next.h).toBeCloseTo(0.3);
		expect(next.x).toBeCloseTo(0.2);
		expect(next.y).toBeCloseTo(0.2);
	});

	it("resize com aspect usa o maior eixo no canto", () => {
		const next = resizeRelRect(
			{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
			"se",
			0.3,
			0.05,
			0.02,
			{ aspect: 1 },
		);
		expect(next.w).toBeCloseTo(0.5);
		expect(next.h).toBeCloseTo(0.5);
	});

	it("resize com aspect respeita os limites", () => {
		const next = resizeRelRect(
			{ x: 0.7, y: 0.7, w: 0.2, h: 0.2 },
			"se",
			0.5,
			0.5,
			0.02,
			{ aspect: 1 },
		);
		expect(next.w).toBeCloseTo(0.3);
		expect(next.h).toBeCloseTo(0.3);
		expect(next.x + next.w).toBeCloseTo(1);
		expect(next.y + next.h).toBeCloseTo(1);
	});

	it("resize em milímetros mantém quadrado dentro do bounds", () => {
		const next = resizeRect({ x: 10, y: 10, w: 20, h: 20 }, "se", 15, 0, {
			min: 2,
			bounds: { x: 0, y: 0, w: 100, h: 100 },
			aspect: 1,
		});
		expect(next).toEqual({ x: 10, y: 10, w: 35, h: 35 });
	});

	it("resize em milímetros respeita bounds customizados", () => {
		const next = resizeRect(
			{ x: 10, y: 10, w: 20, h: 10 },
			"se",
			200,
			200,
			{
				min: 2,
				bounds: { x: 0, y: 0, w: 50, h: 50 },
			},
		);
		expect(next).toEqual({ x: 10, y: 10, w: 40, h: 40 });
	});

	it("resize com aspect em handle de borda mantém o centro perpendicular", () => {
		const next = resizeRelRect(
			{ x: 0.2, y: 0.2, w: 0.2, h: 0.1 },
			"e",
			0.1,
			0,
			0.02,
			{ aspect: 2 },
		);
		expect(next.w).toBeCloseTo(0.3);
		expect(next.h).toBeCloseTo(0.15);
		expect(next.y + next.h / 2).toBeCloseTo(0.25);
	});

	it("mantém o quadrado físico em frações de página", () => {
		const aspect = 297 / 210;
		const next = resizeRelRect(
			{ x: 0.1, y: 0.1, w: 0.05, h: 0.05 * aspect },
			"se",
			0.01,
			0.01,
			0.02,
			{ aspect: 1 / aspect },
		);
		expect(next.h).toBeCloseTo(next.w * aspect);
	});

	it("snap aproxima da grade dentro da tolerância", () => {
		expect(snapToGrid(0.205, 0.02, 0.01)).toBeCloseTo(0.2);
		expect(snapToGrid(0.25, 0.02, 0.005)).toBe(0.25);
	});

	it("une retângulos no bounding box do grupo", () => {
		expect(
			unionRects([
				{ x: 0.1, y: 0.2, w: 0.2, h: 0.1 },
				{ x: 0.5, y: 0.1, w: 0.1, h: 0.4 },
			]),
		).toEqual({ x: 0.1, y: 0.1, w: 0.5, h: 0.4 });
	});

	it("encosta bordas e centros próximos e devolve guias", () => {
		const snap = snapRelRect(
			{ x: 0.198, y: 0.398, w: 0.2, h: 0.1 },
			{
				others: [{ x: 0.2, y: 0.4, w: 0.2, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(snap.dx).toBeCloseTo(0.002);
		expect(snap.dy).toBeCloseTo(0.002);
		expect(snap.guides).toEqual(
			expect.arrayContaining([
				{ axis: "v", position: 0.2 },
				{ axis: "h", position: 0.4 },
			]),
		);
	});

	it("alinha horizontalmente e verticalmente", () => {
		const rects = [
			{ x: 0.1, y: 0.2, w: 0.2, h: 0.1 },
			{ x: 0.4, y: 0.5, w: 0.1, h: 0.2 },
		];
		const left = alignRects(rects, "left");
		expect(left.every((rect) => rect.x === 0.1)).toBe(true);
		const middle = alignRects(rects, "middle-y");
		const centers = middle.map((rect) => rect.y + rect.h / 2);
		expect(centers[0]).toBeCloseTo(centers[1]!);
	});

	it("detecta interseção de retângulos", () => {
		expect(
			rectsIntersect(
				{ x: 0, y: 0, w: 0.5, h: 0.5 },
				{ x: 0.4, y: 0.4, w: 0.4, h: 0.4 },
			),
		).toBe(true);
		expect(
			rectsIntersect(
				{ x: 0, y: 0, w: 0.2, h: 0.2 },
				{ x: 0.4, y: 0.4, w: 0.2, h: 0.2 },
			),
		).toBe(false);
	});

	it("seleciona itens que cruzam a área de seleção", () => {
		const marquee = rectFromPoints(0.1, 0.1, 0.6, 0.6);
		const items = [
			{ id: "a", rect: { x: 0.0, y: 0.0, w: 0.2, h: 0.2 } },
			{ id: "b", rect: { x: 0.8, y: 0.8, w: 0.1, h: 0.1 } },
			{ id: "c", rect: { x: 0.5, y: 0.5, w: 0.2, h: 0.2 } },
		];
		expect(rectsInMarquee(marquee, items).map((item) => item.id)).toEqual([
			"a",
			"c",
		]);
	});

	it("encosta a borda direita na borda esquerda do outro", () => {
		const snap = snapRelRect(
			{ x: 0.296, y: 0.8, w: 0.2, h: 0.1 },
			{
				others: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(snap.dx).toBeCloseTo(0.004);
		expect(snap.guides).toContainEqual({ axis: "v", position: 0.5 });
	});

	it("encosta a borda direita na borda direita do outro", () => {
		const snap = snapRelRect(
			{ x: 0.404, y: 0.8, w: 0.2, h: 0.1 },
			{
				others: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(snap.dx).toBeCloseTo(-0.004);
		// O centro e a borda direita também ficam alinhados: as duas guias
		// precisam aparecer, não só a da esquerda.
		expect(snap.guides).toEqual(
			expect.arrayContaining([
				{ axis: "v", position: 0.5 },
				{ axis: "v", position: 0.6 },
			]),
		);
	});

	it("encosta o centro no centro do outro", () => {
		const snap = snapRelRect(
			{ x: 0.446, y: 0.8, w: 0.2, h: 0.1 },
			{
				others: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(snap.dx).toBeCloseTo(0.004);
		expect(snap.guides).toContainEqual({ axis: "v", position: 0.55 });
	});

	it("encosta a base no topo e o topo na base do outro", () => {
		const bottomToTop = snapRelRect(
			{ x: 0.8, y: 0.296, w: 0.1, h: 0.2 },
			{
				others: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(bottomToTop.dy).toBeCloseTo(0.004);
		expect(bottomToTop.guides).toContainEqual({
			axis: "h",
			position: 0.5,
		});

		const topToBottom = snapRelRect(
			{ x: 0.8, y: 0.604, w: 0.1, h: 0.2 },
			{
				others: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(topToBottom.dy).toBeCloseTo(-0.004);
		expect(topToBottom.guides).toContainEqual({
			axis: "h",
			position: 0.6,
		});
	});

	it("usa a grade na borda mais próxima, não só na esquerda", () => {
		const snap = snapRelRect(
			{ x: 0.09, y: 0.8, w: 0.1, h: 0.1 },
			{
				others: [],
				tolerance: 0.01,
				gridStep: 0.2,
				gridTolerance: 0.02,
			},
		);
		expect(snap.dx).toBeCloseTo(0.01);
		expect(snap.guides).toContainEqual({ axis: "v", position: 0.2 });
	});

	it("encosta nas bordas da página e devolve guia", () => {
		const right = snapRelRect(
			{ x: 0.79, y: 0.5, w: 0.2, h: 0.1 },
			{ others: [], tolerance: 0.02 },
		);
		expect(right.dx).toBeCloseTo(0.01);
		expect(right.guides).toContainEqual({ axis: "v", position: 1 });

		const left = snapRelRect(
			{ x: 0.005, y: 0.5, w: 0.2, h: 0.1 },
			{ others: [], tolerance: 0.02 },
		);
		expect(left.dx).toBeCloseTo(-0.005);
		expect(left.guides).toContainEqual({ axis: "v", position: 0 });
	});

	it("considera as bordas de cada item do grupo", () => {
		const snap = snapRelRects(
			[
				{ x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
				{ x: 0.596, y: 0.6, w: 0.2, h: 0.1 },
			],
			{
				others: [{ x: 0.8, y: 0.5, w: 0.1, h: 0.1 }],
				tolerance: 0.01,
			},
		);
		expect(snap.dx).toBeCloseTo(0.004);
		expect(snap.guides).toContainEqual({ axis: "v", position: 0.8 });
	});
});
