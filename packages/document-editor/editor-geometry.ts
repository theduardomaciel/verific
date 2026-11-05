import type { Rect } from "./coords";
import type { Guide } from "./snapping";

/** Alias de `Rect` para quem pensa em coordenadas relativas 0..1. */
export type RelRect = Rect;

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export function resizeRelRect(
	rect: RelRect,
	handle: ResizeHandle,
	dx: number,
	dy: number,
	min: number,
): RelRect {
	let left = rect.x;
	let top = rect.y;
	let right = rect.x + rect.w;
	let bottom = rect.y + rect.h;

	if (handle.includes("w")) left = Math.min(left + dx, right - min);
	if (handle.includes("e")) right = Math.max(right + dx, left + min);
	if (handle.includes("n")) top = Math.min(top + dy, bottom - min);
	if (handle.includes("s")) bottom = Math.max(bottom + dy, top + min);

	left = clamp(left, 0, 1 - min);
	top = clamp(top, 0, 1 - min);
	right = clamp(right, left + min, 1);
	bottom = clamp(bottom, top + min, 1);

	return { x: left, y: top, w: right - left, h: bottom - top };
}

export function moveRelRect(rect: RelRect, dx: number, dy: number): RelRect {
	return {
		x: clamp(rect.x + dx, 0, 1 - rect.w),
		y: clamp(rect.y + dy, 0, 1 - rect.h),
		w: rect.w,
		h: rect.h,
	};
}

/** Encaixe simples na grade (fracao da pagina). */
export function snapToGrid(
	value: number,
	gridStep: number,
	tolerance: number,
): number {
	if (gridStep <= 0) return value;
	const snapped = Math.round(value / gridStep) * gridStep;
	return Math.abs(snapped - value) <= tolerance ? snapped : value;
}

/** Uniao dos retangulos (bounding box do grupo). */
export function unionRects(rects: readonly RelRect[]): RelRect | null {
	if (rects.length === 0) return null;
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for (const rect of rects) {
		left = Math.min(left, rect.x);
		top = Math.min(top, rect.y);
		right = Math.max(right, rect.x + rect.w);
		bottom = Math.max(bottom, rect.y + rect.h);
	}
	return { x: left, y: top, w: right - left, h: bottom - top };
}

export interface GuideSnapOptions {
	/** Outros elementos (excluindo os que estao sendo movidos). */
	others: readonly RelRect[];
	/** Tolerancia em fracao da pagina. */
	tolerance?: number;
	/** Grade opcional quando nao ha guia no eixo. */
	gridStep?: number;
	gridTolerance?: number;
}

export interface GuideSnapResult {
	dx: number;
	dy: number;
	guides: Guide[];
}

interface AxisSnap {
	delta: number;
	target: number;
}

function bestAxisSnap(
	edges: readonly number[],
	targets: readonly number[],
	tolerance: number,
): AxisSnap | null {
	let best: AxisSnap | null = null;
	for (const target of targets) {
		for (const edge of edges) {
			const delta = target - edge;
			if (Math.abs(delta) > tolerance) continue;
			if (!best || Math.abs(delta) < Math.abs(best.delta)) {
				best = { delta, target };
			}
		}
	}
	return best;
}

/**
 * Encaixa um retangulo (ou grupo) nas bordas/centros dos outros elementos e
 * no centro da pagina. Devolve o deslocamento e as guias a desenhar.
 */
export function snapRelRect(
	rect: RelRect,
	options: GuideSnapOptions,
): GuideSnapResult {
	const tolerance = options.tolerance ?? 0.005;
	const targetsX: number[] = [];
	const targetsY: number[] = [];
	for (const other of options.others) {
		targetsX.push(other.x, other.x + other.w / 2, other.x + other.w);
		targetsY.push(other.y, other.y + other.h / 2, other.y + other.h);
	}
	// O centro da pagina e a ultima prioridade: alinhar a outro elemento
	// costuma ser a intencao.
	targetsX.push(0.5);
	targetsY.push(0.5);

	const x = bestAxisSnap(
		[rect.x, rect.x + rect.w / 2, rect.x + rect.w],
		targetsX,
		tolerance,
	);
	const y = bestAxisSnap(
		[rect.y, rect.y + rect.h / 2, rect.y + rect.h],
		targetsY,
		tolerance,
	);

	let dx = x?.delta ?? 0;
	let dy = y?.delta ?? 0;
	const guides: Guide[] = [];
	if (x) guides.push({ axis: "v", position: x.target });
	if (y) guides.push({ axis: "h", position: y.target });

	if (!x && options.gridStep) {
		const snapped = snapToGrid(
			rect.x,
			options.gridStep,
			options.gridTolerance ?? tolerance,
		);
		if (snapped !== rect.x) {
			dx = snapped - rect.x;
			guides.push({ axis: "v", position: snapped });
		}
	}
	if (!y && options.gridStep) {
		const snapped = snapToGrid(
			rect.y,
			options.gridStep,
			options.gridTolerance ?? tolerance,
		);
		if (snapped !== rect.y) {
			dy = snapped - rect.y;
			guides.push({ axis: "h", position: snapped });
		}
	}

	return { dx, dy, guides };
}

/** Dois retangulos se tocam (inclusive na borda). */
export function rectsIntersect(a: RelRect, b: RelRect): boolean {
	return (
		a.x <= b.x + b.w &&
		a.x + a.w >= b.x &&
		a.y <= b.y + b.h &&
		a.y + a.h >= b.y
	);
}

/** Retangulos que cruzam a area de selecao (marquee). */
export function rectsInMarquee<T extends { rect: RelRect }>(
	marquee: RelRect,
	items: readonly T[],
): T[] {
	return items.filter((item) => rectsIntersect(marquee, item.rect));
}

/** Normaliza dois cantos em um retangulo positivo. */
export function rectFromPoints(
	x1: number,
	y1: number,
	x2: number,
	y2: number,
): RelRect {
	return {
		x: Math.min(x1, x2),
		y: Math.min(y1, y2),
		w: Math.abs(x2 - x1),
		h: Math.abs(y2 - y1),
	};
}

/** Alinha retangulos entre si e devolve os novos x/y. */
export type AlignAxis =
	| "left"
	| "center-x"
	| "right"
	| "top"
	| "middle-y"
	| "bottom";

export function alignRects(
	rects: readonly RelRect[],
	axis: AlignAxis,
): RelRect[] {
	if (rects.length < 2) return [...rects];
	const bounds = unionRects(rects);
	if (!bounds) return [...rects];
	return rects.map((rect) => {
		switch (axis) {
			case "left":
				return { ...rect, x: bounds.x };
			case "center-x":
				return { ...rect, x: bounds.x + (bounds.w - rect.w) / 2 };
			case "right":
				return { ...rect, x: bounds.x + bounds.w - rect.w };
			case "top":
				return { ...rect, y: bounds.y };
			case "middle-y":
				return { ...rect, y: bounds.y + (bounds.h - rect.h) / 2 };
			case "bottom":
				return { ...rect, y: bounds.y + bounds.h - rect.h };
		}
	});
}
