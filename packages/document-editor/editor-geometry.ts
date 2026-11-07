import type { Rect } from "./coords";
import type { Guide } from "./snapping";

/** Alias de `Rect` para quem pensa em coordenadas relativas 0..1. */
export type RelRect = Rect;

export function clamp(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

export type ResizeHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";

export interface ResizeHandleDescriptor {
	key: ResizeHandle;
	/** Horizontal anchor inside the element rect (0 = left, 1 = right). */
	fx: number;
	/** Vertical anchor inside the element rect (0 = top, 1 = bottom). */
	fy: number;
	cursor: string;
}

/** Handles in clockwise order, shared by the document editors. */
export const RESIZE_HANDLES: readonly ResizeHandleDescriptor[] = [
	{ key: "nw", fx: 0, fy: 0, cursor: "nwse-resize" },
	{ key: "n", fx: 0.5, fy: 0, cursor: "ns-resize" },
	{ key: "ne", fx: 1, fy: 0, cursor: "nesw-resize" },
	{ key: "e", fx: 1, fy: 0.5, cursor: "ew-resize" },
	{ key: "se", fx: 1, fy: 1, cursor: "nwse-resize" },
	{ key: "s", fx: 0.5, fy: 1, cursor: "ns-resize" },
	{ key: "sw", fx: 0, fy: 1, cursor: "nesw-resize" },
	{ key: "w", fx: 0, fy: 0.5, cursor: "ew-resize" },
];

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
	/** Pagina usada como alvo (bordas e centro). Padrao: 0..1. */
	page?: RelRect;
	/** Desliga os alvos da pagina. */
	snapToPage?: boolean;
}

export interface GuideSnapResult {
	dx: number;
	dy: number;
	guides: Guide[];
}

interface AxisTarget {
	position: number;
	/** 0 = objetos/area livre; 1 = bordas/centro da pagina. */
	priority: 0 | 1;
}

interface AxisMatch {
	delta: number;
	edge: number;
	target: number;
	priority: 0 | 1;
}

interface AxisSnapResult {
	delta: number;
	guides: number[];
}

/** Diferenca considerada "exatamente alinhada" em fracao da pagina. */
const SNAP_EPSILON = 1e-6;

function axisEdges(rect: RelRect, axis: "x" | "y"): number[] {
	return axis === "x"
		? [rect.x, rect.x + rect.w / 2, rect.x + rect.w]
		: [rect.y, rect.y + rect.h / 2, rect.y + rect.h];
}

function collectMatches(
	rects: readonly RelRect[],
	targets: readonly AxisTarget[],
	axis: "x" | "y",
	tolerance: number,
): AxisMatch[] {
	const matches: AxisMatch[] = [];
	for (const rect of rects) {
		const edges = axisEdges(rect, axis);
		for (const target of targets) {
			for (const edge of edges) {
				const delta = target.position - edge;
				if (Math.abs(delta) <= tolerance) {
					matches.push({
						delta,
						edge,
						target: target.position,
						priority: target.priority,
					});
				}
			}
		}
	}
	return matches;
}

function closestMatch(matches: readonly AxisMatch[]): AxisMatch | null {
	let best: AxisMatch | null = null;
	for (const match of matches) {
		if (!best || Math.abs(match.delta) < Math.abs(best.delta)) {
			best = match;
		}
	}
	return best;
}

function gridDelta(
	rects: readonly RelRect[],
	axis: "x" | "y",
	step: number,
	tolerance: number,
): { delta: number; line: number } | null {
	if (step <= 0) return null;
	let best: { delta: number; line: number } | null = null;
	for (const rect of rects) {
		for (const edge of axisEdges(rect, axis)) {
			const line = Math.round(edge / step) * step;
			const delta = line - edge;
			if (Math.abs(delta) > tolerance) continue;
			if (!best || Math.abs(delta) < Math.abs(best.delta)) {
				best = { delta, line };
			}
		}
	}
	return best;
}

function snapAxis(
	rects: readonly RelRect[],
	targets: readonly AxisTarget[],
	axis: "x" | "y",
	tolerance: number,
	gridStep?: number,
	gridTolerance?: number,
): AxisSnapResult {
	const matches = collectMatches(rects, targets, axis, tolerance);
	const objectMatches = matches.filter((match) => match.priority === 0);
	const pageMatches = matches.filter((match) => match.priority === 1);
	const chosen =
		closestMatch(objectMatches) ?? closestMatch(pageMatches) ?? null;
	let delta = chosen?.delta ?? 0;
	let gridLine: number | null = null;

	// A grade e o ultimo recurso: so entra quando nao ha alvo de objeto
	// nem da pagina dentro da tolerancia.
	if (!chosen && gridStep && gridStep > 0) {
		const grid = gridDelta(
			rects,
			axis,
			gridStep,
			gridTolerance ?? tolerance,
		);
		if (grid) {
			delta = grid.delta;
			gridLine = grid.line;
		}
	}

	// Depois de aplicar o deslocamento, devolve *todas* as bordas/centros
	// que ficaram alinhados, e nao apenas o par que venceu.
	const guidePositions = new Set<number>();
	for (const match of matches) {
		if (Math.abs(match.target - (match.edge + delta)) <= SNAP_EPSILON) {
			guidePositions.add(match.target);
		}
	}
	if (gridLine !== null && Math.abs(delta) > SNAP_EPSILON) {
		guidePositions.add(gridLine);
	}

	return { delta, guides: [...guidePositions] };
}

/**
 * Encaixa um ou varios retangulos (grupo) nas bordas/centros dos outros
 * elementos e da pagina. Devolve o deslocamento e todas as guias ativas.
 */
export function snapRelRects(
	rects: readonly RelRect[],
	options: GuideSnapOptions,
): GuideSnapResult {
	const tolerance = options.tolerance ?? 0.005;
	const targetsX: AxisTarget[] = [];
	const targetsY: AxisTarget[] = [];
	for (const other of options.others) {
		targetsX.push(
			{ position: other.x, priority: 0 },
			{ position: other.x + other.w / 2, priority: 0 },
			{ position: other.x + other.w, priority: 0 },
		);
		targetsY.push(
			{ position: other.y, priority: 0 },
			{ position: other.y + other.h / 2, priority: 0 },
			{ position: other.y + other.h, priority: 0 },
		);
	}
	const page = options.page ?? { x: 0, y: 0, w: 1, h: 1 };
	if (options.snapToPage ?? true) {
		targetsX.push(
			{ position: page.x, priority: 1 },
			{ position: page.x + page.w / 2, priority: 1 },
			{ position: page.x + page.w, priority: 1 },
		);
		targetsY.push(
			{ position: page.y, priority: 1 },
			{ position: page.y + page.h / 2, priority: 1 },
			{ position: page.y + page.h, priority: 1 },
		);
	}

	const x = snapAxis(
		rects,
		targetsX,
		"x",
		tolerance,
		options.gridStep,
		options.gridTolerance,
	);
	const y = snapAxis(
		rects,
		targetsY,
		"y",
		tolerance,
		options.gridStep,
		options.gridTolerance,
	);

	const guides: Guide[] = [];
	for (const position of x.guides) {
		guides.push({ axis: "v", position });
	}
	for (const position of y.guides) {
		guides.push({ axis: "h", position });
	}
	return { dx: x.delta, dy: y.delta, guides };
}

/** Compatibilidade: um unico retangulo movido. */
export function snapRelRect(
	rect: RelRect,
	options: GuideSnapOptions,
): GuideSnapResult {
	return snapRelRects([rect], options);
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
