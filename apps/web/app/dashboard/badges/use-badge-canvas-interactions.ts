"use client";

import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type PointerEvent as ReactPointerEvent,
	type RefObject,
} from "react";

import {
	clamp,
	rectFromPoints,
	rectsInMarquee,
	relativeToBadge,
	resizeRect,
	snapRect,
	unionRects,
	type BadgeLayout,
	type Guide,
	type ResizeHandle,
} from "@verific/document-editor";

import { useStableCallback } from "@/hooks/use-stable-callback";

import {
	DEAD_ZONE_PX,
	MIN_FREE_MM,
	MIN_ITEM_MM,
} from "./badge-canvas-constants";

import type {
	BadgeBeginHandler,
	BadgeDragMode,
	MmRect,
	SnapSettings,
} from "./badge-canvas-types";

interface DragState {
	mode: BadgeDragMode;
	id: string | null;
	/** Itens arrastados juntos (movimento de grupo). */
	ids: readonly string[];
	handle: ResizeHandle | null;
	/** Ponteiro no início do arrasto (mm, coordenadas do crachá). */
	startX: number;
	startY: number;
	/** Retângulo do item/grupo (ou da área livre) no início do arrasto. */
	startRect: MmRect;
	/** Retângulos originais dos itens em mm do crachá. */
	origins: Map<string, MmRect>;
	/** Já empilhou histórico de undo neste arrasto? */
	pushed: boolean;
}

interface MarqueeState {
	startX: number;
	startY: number;
	currentX: number;
	currentY: number;
	additive: boolean;
	moved: boolean;
}

export interface BadgeCanvasInteractionsOptions {
	layout: BadgeLayout;
	selectedIds: readonly string[];
	onSelect: (id: string | null, additive?: boolean) => void;
	onSelectMany?: (ids: string[]) => void;
	onPatch: (fn: (draft: BadgeLayout) => void, pushHistory?: boolean) => void;
	snap: SnapSettings;
	pxPerMm: number;
	toMm: (clientX: number, clientY: number) => { x: number; y: number };
	svgRef: RefObject<SVGSVGElement | null>;
}

export interface BadgeCanvasInteractionsApi {
	guides: Guide[];
	marquee: MmRect | null;
	beginDrag: BadgeBeginHandler;
	beginMarquee: (event: ReactPointerEvent) => void;
	move: (event: ReactPointerEvent) => void;
	end: (event: ReactPointerEvent) => void;
	cancel: () => void;
	nudge: (dxMm: number, dyMm: number) => void;
}

export function useBadgeCanvasInteractions(
	options: BadgeCanvasInteractionsOptions,
): BadgeCanvasInteractionsApi {
	const dragRef = useRef<DragState | null>(null);
	const marqueeRef = useRef<MarqueeState | null>(null);
	const marqueeFrameRef = useRef<number | null>(null);
	const pendingMarqueeRef = useRef<MmRect | null>(null);

	const [guides, setGuides] = useState<Guide[]>([]);
	const [marquee, setMarquee] = useState<MmRect | null>(null);

	const flushMarquee = useCallback(() => {
		marqueeFrameRef.current = null;
		setMarquee(pendingMarqueeRef.current);
		pendingMarqueeRef.current = null;
	}, []);

	const scheduleMarquee = useCallback(
		(rect: MmRect) => {
			pendingMarqueeRef.current = rect;
			if (marqueeFrameRef.current !== null) return;
			marqueeFrameRef.current = requestAnimationFrame(flushMarquee);
		},
		[flushMarquee],
	);

	const cancelMarqueeFrame = useCallback(() => {
		if (marqueeFrameRef.current !== null) {
			cancelAnimationFrame(marqueeFrameRef.current);
			marqueeFrameRef.current = null;
		}
		pendingMarqueeRef.current = null;
	}, []);

	useEffect(
		() => () => {
			cancelMarqueeFrame();
		},
		[cancelMarqueeFrame],
	);

	const beginDrag = useStableCallback(
		(
			event: ReactPointerEvent,
			id: string | null,
			mode: BadgeDragMode,
			handle: ResizeHandle | null = null,
		) => {
			if (event.button !== 0) return;
			const additive = event.shiftKey || event.metaKey || event.ctrlKey;
			if (additive && id) {
				event.preventDefault();
				event.stopPropagation();
				options.onSelect(id, true);
				return;
			}
			event.stopPropagation();
			const svg = options.svgRef.current;
			svg?.setPointerCapture(event.pointerId);
			svg?.focus({ preventScroll: true });
			const point = options.toMm(event.clientX, event.clientY);
			const item = id
				? options.layout.items.find((entry) => entry.id === id)
				: undefined;
			const ids =
				(mode === "move-item" || mode === "resize-item") && id
					? options.selectedIds.includes(id)
						? options.selectedIds
						: [id]
					: [];
			const origins = new Map<string, MmRect>();
			for (const candidate of options.layout.items) {
				if (ids.includes(candidate.id)) {
					origins.set(
						candidate.id,
						relativeToBadge(
							candidate.rect,
							options.layout.freeArea,
						),
					);
				}
			}
			const group = unionRects([...origins.values()]);
			const startRect: MmRect = item
				? (mode === "move-item" || ids.length > 1) && group
					? group
					: relativeToBadge(item.rect, options.layout.freeArea)
				: {
						x: options.layout.freeArea.x,
						y: options.layout.freeArea.y,
						w: options.layout.freeArea.w,
						h: options.layout.freeArea.h,
					};
			dragRef.current = {
				mode,
				id,
				ids,
				handle,
				startX: point.x,
				startY: point.y,
				startRect,
				origins,
				pushed: false,
			};
			if (id && !options.selectedIds.includes(id)) {
				options.onSelect(id, false);
			}
		},
	);

	const beginMarquee = useStableCallback((event: ReactPointerEvent) => {
		if (event.button !== 0) return;
		const point = options.toMm(event.clientX, event.clientY);
		marqueeRef.current = {
			startX: point.x,
			startY: point.y,
			currentX: point.x,
			currentY: point.y,
			additive: event.shiftKey || event.metaKey || event.ctrlKey,
			moved: false,
		};
		options.svgRef.current?.setPointerCapture(event.pointerId);
	});

	const move = useStableCallback((event: ReactPointerEvent) => {
		const marqueeState = marqueeRef.current;
		if (marqueeState) {
			const point = options.toMm(event.clientX, event.clientY);
			marqueeState.currentX = point.x;
			marqueeState.currentY = point.y;
			const rect = rectFromPoints(
				marqueeState.startX,
				marqueeState.startY,
				point.x,
				point.y,
			);
			if (rect.w > 1 || rect.h > 1) marqueeState.moved = true;
			scheduleMarquee(rect);
			return;
		}

		const drag = dragRef.current;
		if (!drag) return;
		const point = options.toMm(event.clientX, event.clientY);
		let dx = point.x - drag.startX;
		let dy = point.y - drag.startY;

		// Zona morta: um clique simples não mexe nem suja o histórico.
		const dead = DEAD_ZONE_PX / options.pxPerMm;
		if (!drag.pushed && Math.abs(dx) < dead && Math.abs(dy) < dead) {
			return;
		}

		// Histórico empilhado uma única vez, no primeiro movimento real.
		const apply = (fn: (draft: BadgeLayout) => void) => {
			const push = !drag.pushed;
			drag.pushed = true;
			options.onPatch(fn, push);
		};

		const { layout, snap } = options;
		const freeArea = layout.freeArea;
		const snapOpts = {
			gridSizeMm: snap.gridSizeMm,
			gridOn: snap.gridOn,
			toleranceMm: snap.toleranceMm,
			snapToItems: snap.snapItems,
			snapToFreeArea: snap.snapFree,
		};
		const isFreeMode =
			drag.mode === "move-free" || drag.mode === "resize-free";
		const badgeRect: MmRect = {
			x: 0,
			y: 0,
			w: layout.badgeW,
			h: layout.badgeH,
		};
		// Alvos de encaixe: itens (+ área livre) para itens; só o crachá para a área livre.
		const others: MmRect[] = isFreeMode
			? []
			: layout.items
					.filter(
						(item) => item.enabled && !drag.ids.includes(item.id),
					)
					.map((item) => relativeToBadge(item.rect, freeArea));
		const snapTarget: MmRect = isFreeMode
			? badgeRect
			: { x: freeArea.x, y: freeArea.y, w: freeArea.w, h: freeArea.h };
		const start = drag.startRect;

		if (drag.mode === "move-item" || drag.mode === "move-free") {
			const raw = { ...start, x: start.x + dx, y: start.y + dy };
			const snapped = snapRect(raw, others, snapTarget, snapOpts);
			setGuides(snapped.guides);
			const bounds = isFreeMode ? badgeRect : freeArea;
			const nx = clamp(
				snapped.rect.x,
				bounds.x,
				bounds.x + bounds.w - start.w,
			);
			const ny = clamp(
				snapped.rect.y,
				bounds.y,
				bounds.y + bounds.h - start.h,
			);
			if (drag.mode === "move-item" && drag.id) {
				const ids = drag.ids.length > 0 ? drag.ids : [drag.id];
				const offsetX = nx - start.x;
				const offsetY = ny - start.y;
				apply((draft) => {
					for (const id of ids) {
						const origin = drag.origins.get(id);
						const target = draft.items.find(
							(item) => item.id === id,
						);
						if (!origin || !target) continue;
						target.rect = {
							...target.rect,
							x:
								(origin.x + offsetX - draft.freeArea.x) /
								draft.freeArea.w,
							y:
								(origin.y + offsetY - draft.freeArea.y) /
								draft.freeArea.h,
						};
					}
				});
			} else {
				apply((draft) => {
					draft.freeArea.x = nx;
					draft.freeArea.y = ny;
				});
			}
			return;
		}

		// Resize (item/grupo ou área livre) por qualquer handle.
		const handle = drag.handle;
		if (!handle) return;
		const west = handle.includes("w");
		const east = handle.includes("e");
		const north = handle.includes("n");
		const south = handle.includes("s");
		// Encaixa a(s) borda(s) que se movem, como pontos de tamanho zero.
		const edgeX = west
			? start.x + dx
			: east
				? start.x + start.w + dx
				: start.x;
		const edgeY = north
			? start.y + dy
			: south
				? start.y + start.h + dy
				: start.y;
		const snapped = snapRect(
			{ x: edgeX, y: edgeY, w: 0, h: 0 },
			others,
			snapTarget,
			snapOpts,
		);
		const activeGuides: Guide[] = [];
		if (west || east) {
			dx += snapped.rect.x - edgeX;
			for (const guide of snapped.guides) {
				if (guide.axis === "v") activeGuides.push(guide);
			}
		}
		if (north || south) {
			dy += snapped.rect.y - edgeY;
			for (const guide of snapped.guides) {
				if (guide.axis === "h") activeGuides.push(guide);
			}
		}
		setGuides(activeGuides);

		if (drag.mode === "resize-item" && drag.id) {
			const ids = drag.ids.length > 0 ? drag.ids : [drag.id];
			const single =
				ids.length === 1
					? layout.items.find((item) => item.id === ids[0])
					: null;
			const next = resizeRect(start, handle, dx, dy, {
				min: MIN_ITEM_MM,
				bounds: freeArea,
				aspect: single?.kind === "qr" ? 1 : undefined,
			});
			const scaleX = start.w > 0 ? next.w / start.w : 1;
			const scaleY = start.h > 0 ? next.h / start.h : 1;
			apply((draft) => {
				for (const id of ids) {
					const origin = drag.origins.get(id);
					const target = draft.items.find((item) => item.id === id);
					if (!origin || !target) continue;
					const scaledX = single
						? next.x
						: next.x + (origin.x - start.x) * scaleX;
					const scaledY = single
						? next.y
						: next.y + (origin.y - start.y) * scaleY;
					target.rect = {
						x: (scaledX - draft.freeArea.x) / draft.freeArea.w,
						y: (scaledY - draft.freeArea.y) / draft.freeArea.h,
						w:
							(single ? next.w : origin.w * scaleX) /
							draft.freeArea.w,
						h:
							(single ? next.h : origin.h * scaleY) /
							draft.freeArea.h,
					};
				}
			});
		} else if (drag.mode === "resize-free") {
			const next = resizeRect(start, handle, dx, dy, {
				min: MIN_FREE_MM,
				bounds: badgeRect,
			});
			apply((draft) => {
				draft.freeArea.x = next.x;
				draft.freeArea.y = next.y;
				draft.freeArea.w = next.w;
				draft.freeArea.h = next.h;
			});
		}
	});

	const end = useStableCallback((event: ReactPointerEvent) => {
		if (options.svgRef.current?.hasPointerCapture(event.pointerId)) {
			options.svgRef.current.releasePointerCapture(event.pointerId);
		}
		const marqueeState = marqueeRef.current;
		const hadDrag = dragRef.current !== null;
		marqueeRef.current = null;
		dragRef.current = null;
		cancelMarqueeFrame();
		setMarquee(null);
		if (marqueeState) {
			if (!marqueeState.moved) {
				if (!marqueeState.additive) options.onSelect(null);
				return;
			}
			const rect = rectFromPoints(
				marqueeState.startX,
				marqueeState.startY,
				marqueeState.currentX,
				marqueeState.currentY,
			);
			const hits = rectsInMarquee(
				rect,
				options.layout.items
					.filter((item) => item.enabled)
					.map((item) => ({
						id: item.id,
						rect: relativeToBadge(
							item.rect,
							options.layout.freeArea,
						),
					})),
			).map((item) => item.id);
			const next = marqueeState.additive
				? [...new Set([...options.selectedIds, ...hits])]
				: hits;
			if (options.onSelectMany) options.onSelectMany(next);
			else options.onSelect(next[0] ?? null);
			return;
		}
		if (!hadDrag) return;
		setGuides([]);
	});

	const cancel = useStableCallback(() => {
		marqueeRef.current = null;
		dragRef.current = null;
		cancelMarqueeFrame();
		setMarquee(null);
		setGuides([]);
	});

	const nudge = useStableCallback((dxMm: number, dyMm: number) => {
		if (options.selectedIds.length === 0) return;
		const ids = [...options.selectedIds];
		options.onPatch((draft) => {
			for (const id of ids) {
				const item = draft.items.find((entry) => entry.id === id);
				if (!item) continue;
				item.rect = {
					...item.rect,
					x: clamp(
						item.rect.x + dxMm / draft.freeArea.w,
						0,
						1 - item.rect.w,
					),
					y: clamp(
						item.rect.y + dyMm / draft.freeArea.h,
						0,
						1 - item.rect.h,
					),
				};
			}
		}, true);
	});

	return {
		guides,
		marquee,
		beginDrag,
		beginMarquee,
		move,
		end,
		cancel,
		nudge,
	};
}
