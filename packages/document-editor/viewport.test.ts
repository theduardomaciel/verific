import { describe, expect, it } from "vitest";

import {
	clampView,
	fitView,
	pageToView,
	panByPixels,
	viewBoxOf,
	viewToPage,
	widthForZoom,
	zoomAt,
	zoomPercent,
} from "./viewport";

const ASPECT = 297 / 210;

describe("viewport", () => {
	it("fitView inclui o padding nas quatro bordas", () => {
		const fit = fitView();
		expect(fit.x).toBeCloseTo(0);
		expect(fit.y).toBeCloseTo(0);
		expect(fit.w).toBe(1);
		expect(fitView(0.03)).toEqual({ x: -0.03, y: -0.03, w: 1.06 });
	});

	it("viewBoxOf converte y para unidades de largura", () => {
		const box = viewBoxOf(fitView(0.03), ASPECT);
		expect(box.x).toBe(-0.03);
		expect(box.y).toBeCloseTo(-0.03 / ASPECT);
		expect(box.w).toBe(1.06);
		expect(box.h).toBeCloseTo(1.06 / ASPECT);
	});

	it("viewToPage e pageToView são inversos", () => {
		const view = { x: 0.12, y: -0.04, w: 0.64 };
		const page = viewToPage(view, 0.25, 0.75);
		const back = pageToView(view, page.x, page.y);
		expect(back.fx).toBeCloseTo(0.25);
		expect(back.fy).toBeCloseTo(0.75);
	});

	it("zoomAt mantém o ponto sob a âncora", () => {
		const view = { x: 0, y: 0, w: 1 };
		const anchor = viewToPage(view, 0.25, 0.5);
		const next = zoomAt(view, 2, 0.25, 0.5);
		expect(next.w).toBe(0.5);
		expect(viewToPage(next, 0.25, 0.5).x).toBeCloseTo(anchor.x);
		expect(viewToPage(next, 0.25, 0.5).y).toBeCloseTo(anchor.y);
	});

	it("zoomAt respeita os limites de zoom", () => {
		const view = { x: 0, y: 0, w: 1 };
		expect(zoomAt(view, 100, 0.5, 0.5, 0.2, 2).w).toBe(0.2);
		expect(zoomAt(view, 0.001, 0.5, 0.5, 0.2, 2).w).toBe(2);
	});

	it("panByPixels move o conteúdo junto com o ponteiro", () => {
		const view = { x: 0, y: 0, w: 0.5 };
		expect(panByPixels(view, 100, 0, 1000)).toEqual({
			x: -0.05,
			y: 0,
			w: 0.5,
		});
	});

	it("clampView centraliza a página quando ela cabe", () => {
		const clamped = clampView({ x: 5, y: -5, w: 1.06 });
		expect(clamped.x).toBeCloseTo(-0.03);
		expect(clamped.y).toBeCloseTo(-0.03);
		expect(clamped.w).toBe(1.06);
	});

	it("clampView mantém parte da página visível", () => {
		const clamped = clampView(
			{ x: -10, y: 10, w: 0.5 },
			{ keepVisible: 0.75 },
		);
		expect(clamped.x).toBeCloseTo(-0.125);
		expect(clamped.y).toBeCloseTo(0.625);
	});

	it("calcula o zoom físico da página", () => {
		const page = 1122.52;
		expect(zoomPercent({ x: 0, y: 0, w: 1 }, page, page)).toBeCloseTo(100);
		expect(zoomPercent({ x: 0, y: 0, w: 0.5 }, page, page)).toBeCloseTo(
			200,
		);
		expect(widthForZoom(200, page, page)).toBeCloseTo(0.5);
	});
});
