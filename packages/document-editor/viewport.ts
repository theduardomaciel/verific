import type { Rect } from "./coords";

/**
 * Viewport for a page stored in normalized coordinates.
 *
 * `x` and `y` are the page fractions at the top-left corner of the visible
 * area, and `w` is the visible width in page fractions. The visible height is
 * also `w` because the canvas keeps the page aspect ratio. Panning and
 * zooming are therefore a three-number concern, and hit-testing stays
 * independent from the rendered size and the zoom level.
 */

export interface Viewport {
	x: number;
	y: number;
	w: number;
}

/** Rect in fractions of the rendered canvas (0..1 on both axes). */
export interface ViewportFrame {
	left: number;
	top: number;
	width: number;
	height: number;
}

export interface ViewClampOptions {
	/** Smallest visible width (maximum zoom-in). */
	minW?: number;
	/** Largest visible width (maximum zoom-out). */
	maxW?: number;
	/**
	 * Minimum fraction of the viewport that must still show the page when
	 * zoomed in. 1 means the page must always cover the whole viewport.
	 */
	keepVisible?: number;
}

function clampValue(value: number, min: number, max: number): number {
	return Math.max(min, Math.min(max, value));
}

/** View that shows the whole page plus `padding` (page-width fraction). */
export function fitView(padding = 0): Viewport {
	const p = Math.max(0, padding);
	return { x: -p, y: -p, w: 1 + p * 2 };
}

/** `viewBox` in page-width units. */
export function viewBoxOf(view: Viewport, aspect: number) {
	return {
		x: view.x,
		y: view.y / aspect,
		w: view.w,
		h: view.w / aspect,
	};
}

/** Viewport fraction (0..1 of the rendered box) to page fraction. */
export function viewToPage(
	view: Viewport,
	fx: number,
	fy: number,
): { x: number; y: number } {
	return { x: view.x + fx * view.w, y: view.y + fy * view.w };
}

/** Page fraction to viewport fraction (0..1 of the rendered box). */
export function pageToView(
	view: Viewport,
	x: number,
	y: number,
): { fx: number; fy: number } {
	if (view.w <= 0) return { fx: 0, fy: 0 };
	return { fx: (x - view.x) / view.w, fy: (y - view.y) / view.w };
}

/**
 * Page rect to fractions of the rendered canvas, without clipping.
 *
 * Both axes divide by `view.w` because the visible height in page
 * fractions equals the visible width (the canvas keeps the page aspect).
 */
export function pageRectToViewport(rect: Rect, view: Viewport): ViewportFrame {
	if (view.w <= 0) return { left: 0, top: 0, width: 0, height: 0 };
	return {
		left: (rect.x - view.x) / view.w,
		top: (rect.y - view.y) / view.w,
		width: rect.w / view.w,
		height: rect.h / view.w,
	};
}

/**
 * Part of the page rect that is currently visible, in page fractions.
 * Returns `null` when the rect is completely outside the viewport.
 */
export function visiblePageRect(rect: Rect, view: Viewport): Rect | null {
	const left = Math.max(rect.x, view.x);
	const top = Math.max(rect.y, view.y);
	const right = Math.min(rect.x + rect.w, view.x + view.w);
	const bottom = Math.min(rect.y + rect.h, view.y + view.w);
	if (right <= left || bottom <= top) return null;
	return { x: left, y: top, w: right - left, h: bottom - top };
}

/**
 * Visible portion of a page rect in fractions of the rendered canvas.
 * `null` when the rect is completely outside the viewport.
 */
export function visibleViewportFrame(
	rect: Rect,
	view: Viewport,
): ViewportFrame | null {
	const visible = visiblePageRect(rect, view);
	if (!visible) return null;
	return pageRectToViewport(visible, view);
}

/** Whether the rect extends past the visible page area. */
export function isPageRectClipped(rect: Rect, view: Viewport): boolean {
	return (
		rect.x < view.x ||
		rect.y < view.y ||
		rect.x + rect.w > view.x + view.w ||
		rect.y + rect.h > view.y + view.w
	);
}

/**
 * Zoom around a viewport anchor. `factor > 1` zooms in. The page point under
 * the anchor stays put.
 */
export function zoomAt(
	view: Viewport,
	factor: number,
	fx: number,
	fy: number,
	minW = 0,
	maxW = Number.POSITIVE_INFINITY,
): Viewport {
	if (!Number.isFinite(factor) || factor <= 0) return view;
	const nextW = clampValue(view.w / factor, minW, maxW);
	if (nextW === view.w) return view;
	const anchorX = view.x + fx * view.w;
	const anchorY = view.y + fy * view.w;
	return {
		x: anchorX - fx * nextW,
		y: anchorY - fy * nextW,
		w: nextW,
	};
}

/** Pan by a delta in page fractions. */
export function panBy(view: Viewport, dx: number, dy: number): Viewport {
	return { ...view, x: view.x + dx, y: view.y + dy };
}

/**
 * Pan by a pointer delta in CSS pixels. The content follows the pointer, so
 * dragging right moves the page right (the view itself moves left).
 */
export function panByPixels(
	view: Viewport,
	dxPx: number,
	dyPx: number,
	viewportWidthPx: number,
): Viewport {
	if (viewportWidthPx <= 0) return view;
	const perPx = view.w / viewportWidthPx;
	return { ...view, x: view.x - dxPx * perPx, y: view.y - dyPx * perPx };
}

/**
 * Keep the view sane: clamp the width and stop the page from leaving the
 * viewport. When the page fits, it is centered.
 */
export function clampView(
	view: Viewport,
	options: ViewClampOptions = {},
): Viewport {
	const minW = options.minW ?? 0;
	const maxW = options.maxW ?? Number.POSITIVE_INFINITY;
	const keepVisible = clampValue(options.keepVisible ?? 0.75, 0, 1);
	const w = clampValue(view.w, minW, maxW);
	if (w >= 1) {
		const centered = (1 - w) / 2;
		return { x: centered, y: centered, w };
	}
	const lo = -(1 - keepVisible) * w;
	const hi = 1 - keepVisible * w;
	return {
		x: clampValue(view.x, lo, hi),
		y: clampValue(view.y, lo, hi),
		w,
	};
}

/** Zoom percentage where 100% is the page rendered at its physical size. */
export function zoomPercent(
	view: Viewport,
	viewportWidthPx: number,
	pageWidthPx: number,
): number {
	if (viewportWidthPx <= 0 || pageWidthPx <= 0 || view.w <= 0) return 100;
	return (viewportWidthPx / view.w / pageWidthPx) * 100;
}

/** Visible width that renders at `percent` of the physical page width. */
export function widthForZoom(
	percent: number,
	viewportWidthPx: number,
	pageWidthPx: number,
): number {
	if (viewportWidthPx <= 0 || pageWidthPx <= 0 || percent <= 0) return 1;
	return viewportWidthPx / (pageWidthPx * (percent / 100));
}
