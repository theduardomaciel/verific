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
	rectFromPoints,
	rectsInMarquee,
	resizeRelRect,
	snapRelRects,
	unionRects,
	type Guide,
	type RelRect,
	type ResizeHandle,
} from "@verific/document-editor";
import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import { useStableCallback } from "@/hooks/use-stable-callback";
import { CERT_ASPECT } from "@/lib/certificates/canvas-geometry";

/** Distâncias de encaixe/arraste medidas em pixels de tela. */
const SNAP_PX = 6;
const GRID_SNAP_PX = 4;
const DRAG_THRESHOLD_PX = 2;
const MARQUEE_THRESHOLD_PX = 4;

interface DragState {
	ids: string[];
	mode: "move" | "resize";
	handle: ResizeHandle | null;
	pointerId: number;
	startX: number;
	startY: number;
	group: RelRect;
	origins: Map<string, RelRect>;
	/** Fonte original p/ o modo "escalar com a caixa". */
	baseFontSizePt?: number;
	scaleFont?: boolean;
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

export interface CanvasInteractionsOptions {
	layout: CertificateTemplateLayout;
	selectedIds: readonly string[];
	onSelect: (id: string | null, additive?: boolean) => void;
	onSelectMany?: (ids: string[]) => void;
	onPatch: (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory?: boolean,
	) => void;
	showGrid: boolean;
	gridStep: number;
	/** Unidade do viewBox por pixel de tela. */
	unit: number;
	toRel: (clientX: number, clientY: number) => { x: number; y: number };
	viewportRef: RefObject<HTMLDivElement | null>;
	focusCanvas: () => void;
	/** Marca/desmarca o gesto para o viewport ignorar a roda. */
	onActiveChange?: (active: boolean) => void;
	/** Compartilhado com a sincronização do modo "escalar com a caixa". */
	skipBoxResizeRef: RefObject<Set<string>>;
}

export interface CanvasInteractionsApi {
	guides: Guide[];
	marquee: RelRect | null;
	isActive: () => boolean;
	beginDrag: (
		event: ReactPointerEvent,
		id: string,
		mode: "move" | "resize",
		handle?: ResizeHandle | null,
	) => void;
	beginMarquee: (event: ReactPointerEvent) => void;
	move: (event: ReactPointerEvent) => void;
	end: (event: ReactPointerEvent) => void;
	cancel: () => void;
}

const rectOf = (element: CertificateTemplateElement): RelRect => ({
	x: element.x,
	y: element.y,
	w: element.w,
	h: element.h,
});

const isTextElement = (element: CertificateTemplateElement) =>
	element.type === "text" ||
	element.type === "dynamic_field" ||
	element.type === "verification" ||
	element.type === "verification_code";

export function useCanvasInteractions(
	options: CanvasInteractionsOptions,
): CanvasInteractionsApi {
	const dragRef = useRef<DragState | null>(null);
	const marqueeRef = useRef<MarqueeState | null>(null);
	const marqueeFrameRef = useRef<number | null>(null);
	const pendingMarqueeRef = useRef<RelRect | null>(null);
	const activeChangeRef = useRef(options.onActiveChange);

	const [guides, setGuides] = useState<Guide[]>([]);
	const [marquee, setMarquee] = useState<RelRect | null>(null);

	useEffect(() => {
		activeChangeRef.current = options.onActiveChange;
	});

	const setActive = useCallback((active: boolean) => {
		activeChangeRef.current?.(active);
	}, []);

	const flushMarquee = useCallback(() => {
		marqueeFrameRef.current = null;
		setMarquee(pendingMarqueeRef.current);
		pendingMarqueeRef.current = null;
	}, []);

	const scheduleMarquee = useCallback(
		(rect: RelRect) => {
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
			id: string,
			mode: "move" | "resize",
			handle: ResizeHandle | null = null,
		) => {
			if (event.button !== 0) return;
			event.stopPropagation();
			// Alças sempre redimensionam; Ctrl/Cmd/Shift só fazem seleção
			// aditiva no corpo do elemento.
			const additive =
				mode === "move" &&
				(event.shiftKey || event.metaKey || event.ctrlKey);
			if (additive) {
				event.preventDefault();
				options.onSelect(id, true);
				return;
			}
			const element = options.layout.elements.find(
				(item) => item.id === id,
			);
			if (!element) return;
			if (element.locked) {
				if (!options.selectedIds.includes(id)) {
					options.onSelect(id, false);
				}
				return;
			}
			options.focusCanvas();
			const ids =
				mode === "resize"
					? [id]
					: options.selectedIds.includes(id)
						? options.selectedIds
						: [id];
			const lockedIds = new Set(
				options.layout.elements
					.filter((item) => item.locked)
					.map((item) => item.id),
			);
			const movableIds = ids.filter((itemId) => !lockedIds.has(itemId));
			if (movableIds.length === 0) return;
			if (!options.selectedIds.includes(id)) {
				options.onSelect(id, false);
			}
			const origins = new Map<string, RelRect>();
			for (const item of options.layout.elements) {
				if (movableIds.includes(item.id)) {
					origins.set(item.id, rectOf(item));
				}
			}
			const group = unionRects([...origins.values()]);
			if (!group) return;
			const point = options.toRel(event.clientX, event.clientY);
			dragRef.current = {
				ids: movableIds,
				mode,
				handle,
				pointerId: event.pointerId,
				startX: point.x,
				startY: point.y,
				group,
				origins,
				baseFontSizePt: element.fontSizePt,
				scaleFont:
					mode === "resize" &&
					element.boxMode === "scale" &&
					isTextElement(element),
				pushed: false,
			};
			setActive(true);
		},
	);

	const beginMarquee = useStableCallback((event: ReactPointerEvent) => {
		if (event.button !== 0) return;
		options.focusCanvas();
		const point = options.toRel(event.clientX, event.clientY);
		marqueeRef.current = {
			startX: point.x,
			startY: point.y,
			currentX: point.x,
			currentY: point.y,
			additive: event.shiftKey || event.metaKey || event.ctrlKey,
			moved: false,
		};
		options.viewportRef.current?.setPointerCapture(event.pointerId);
		setActive(true);
	});

	const move = useStableCallback((event: ReactPointerEvent) => {
		const unit = options.unit;
		const marqueeState = marqueeRef.current;
		if (marqueeState) {
			const point = options.toRel(event.clientX, event.clientY);
			marqueeState.currentX = point.x;
			marqueeState.currentY = point.y;
			const rect = rectFromPoints(
				marqueeState.startX,
				marqueeState.startY,
				point.x,
				point.y,
			);
			if (
				rect.w > MARQUEE_THRESHOLD_PX * unit ||
				rect.h > MARQUEE_THRESHOLD_PX * unit
			) {
				marqueeState.moved = true;
			}
			scheduleMarquee(rect);
			return;
		}

		const drag = dragRef.current;
		if (!drag) return;
		const point = options.toRel(event.clientX, event.clientY);
		const rawDx = point.x - drag.startX;
		const rawDy = point.y - drag.startY;
		if (
			Math.abs(rawDx) < DRAG_THRESHOLD_PX * unit &&
			Math.abs(rawDy) < DRAG_THRESHOLD_PX * unit &&
			!drag.pushed
		) {
			return;
		}

		// Captura tardia: um clique simples (e o duplo clique) nunca
		// sequestra o ponteiro, então o onDoubleClick do elemento dispara.
		if (!drag.pushed) {
			try {
				options.viewportRef.current?.setPointerCapture(drag.pointerId);
			} catch {
				// Ponteiro já liberado (ex.: duplo clique rápido).
			}
		}
		const pushHistory = !drag.pushed;
		drag.pushed = true;

		const snapTolerance = SNAP_PX * unit;
		const gridTolerance = GRID_SNAP_PX * unit;

		if (drag.mode === "move") {
			const rawGroup = {
				...drag.group,
				x: drag.group.x + rawDx,
				y: drag.group.y + rawDy,
			};
			const moving: RelRect[] = [];
			for (const id of drag.ids) {
				const origin = drag.origins.get(id);
				if (!origin) continue;
				moving.push({
					x: origin.x + rawDx,
					y: origin.y + rawDy,
					w: origin.w,
					h: origin.h,
				});
			}
			// O grupo entra além de cada item: o centro do grupo pode não
			// coincidir com nenhuma borda individual.
			moving.push(rawGroup);
			const others = options.layout.elements
				.filter(
					(element) =>
						element.enabled && !drag.ids.includes(element.id),
				)
				.map(rectOf);
			const snap = snapRelRects(moving, {
				others,
				tolerance: snapTolerance,
				gridStep: options.showGrid ? options.gridStep : undefined,
				gridTolerance,
			});
			setGuides(snap.guides);
			const dx = rawDx + snap.dx;
			const dy = rawDy + snap.dy;
			options.onPatch((draft) => {
				for (const id of drag.ids) {
					const origin = drag.origins.get(id);
					const target = draft.elements.find(
						(element) => element.id === id,
					);
					if (!origin || !target) continue;
					target.x = Math.max(
						0,
						Math.min(1 - origin.w, origin.x + dx),
					);
					target.y = Math.max(
						0,
						Math.min(1 - origin.h, origin.y + dy),
					);
				}
			}, pushHistory);
			return;
		}

		const id = drag.ids[0];
		const origin = id ? drag.origins.get(id) : undefined;
		if (!id || !origin || !drag.handle) return;
		const handle = drag.handle;
		const west = handle.includes("w");
		const east = handle.includes("e");
		const north = handle.includes("n");
		const south = handle.includes("s");
		const probe = {
			x: west
				? origin.x + rawDx
				: east
					? origin.x + origin.w + rawDx
					: origin.x,
			y: north
				? origin.y + rawDy
				: south
					? origin.y + origin.h + rawDy
					: origin.y,
			w: 0,
			h: 0,
		};
		const others = options.layout.elements
			.filter((element) => element.enabled && element.id !== id)
			.map(rectOf);
		const snap = snapRelRects([probe], {
			others,
			tolerance: snapTolerance,
			gridStep: options.showGrid ? options.gridStep : undefined,
			gridTolerance,
		});
		const adjDx = rawDx + (west || east ? snap.dx : 0);
		const adjDy = rawDy + (north || south ? snap.dy : 0);
		const resizingElement = options.layout.elements.find(
			(item) => item.id === id,
		);
		const next = resizeRelRect(origin, handle, adjDx, adjDy, 0.02, {
			// QR codes are physical squares: stored h/w = 1/ASPECT.
			aspect:
				resizingElement?.type === "qr" ? 1 / CERT_ASPECT : undefined,
		});
		setGuides(
			snap.guides.filter(
				(guide) =>
					((west || east) && guide.axis === "v") ||
					((north || south) && guide.axis === "h"),
			),
		);
		if (drag.scaleFont) options.skipBoxResizeRef.current.add(id);
		options.onPatch((draft) => {
			const target = draft.elements.find((item) => item.id === id);
			if (!target) return;
			target.x = next.x;
			target.y = next.y;
			target.w = next.w;
			target.h = next.h;
			if (
				drag.scaleFont &&
				drag.baseFontSizePt !== undefined &&
				origin.h > 1e-6
			) {
				const ratio = next.h / origin.h;
				target.fontSizePt = Math.max(
					4,
					Math.min(144, drag.baseFontSizePt * ratio),
				);
			}
		}, pushHistory);
	});

	const end = useStableCallback((event: ReactPointerEvent) => {
		if (options.viewportRef.current?.hasPointerCapture(event.pointerId)) {
			options.viewportRef.current.releasePointerCapture(event.pointerId);
		}
		const marqueeState = marqueeRef.current;
		const hadDrag = dragRef.current !== null;
		marqueeRef.current = null;
		dragRef.current = null;
		cancelMarqueeFrame();
		setMarquee(null);

		if (marqueeState) {
			setActive(false);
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
				options.layout.elements
					.filter((element) => element.enabled)
					.map((element) => ({
						id: element.id,
						rect: rectOf(element),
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
		setActive(false);
		setGuides([]);
	});

	const cancel = useStableCallback(() => {
		marqueeRef.current = null;
		dragRef.current = null;
		cancelMarqueeFrame();
		setMarquee(null);
		setGuides([]);
		setActive(false);
	});

	const isActive = useStableCallback(
		() => dragRef.current !== null || marqueeRef.current !== null,
	);

	return {
		guides,
		marquee,
		isActive,
		beginDrag,
		beginMarquee,
		move,
		end,
		cancel,
	};
}
