/**
 * Geometria base compartilhada (coordenadas relativas 0..1, origem topo-esquerdo).
 * Crachás usam mm absoluto; certificados usam fração da página. As operações
 * abaixo são unitárias e servem aos dois (o canvas converte para px/mm).
 */

export interface RelRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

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

/** Encaixe simples à grade (fração da página). */
export function snapToGrid(
	value: number,
	gridStep: number,
	tolerance: number,
): number {
	if (gridStep <= 0) return value;
	const snapped = Math.round(value / gridStep) * gridStep;
	return Math.abs(snapped - value) <= tolerance ? snapped : value;
}
