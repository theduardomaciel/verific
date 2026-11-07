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
	clampView,
	fitView,
	panByPixels,
	viewToPage,
	widthForZoom,
	zoomAt,
	zoomPercent,
	type Viewport,
} from "@verific/document-editor";

import {
	CERT_PAD,
	CERT_PAGE_WIDTH_PX,
} from "@/lib/certificates/canvas-geometry";

/** Limites de zoom em relação ao tamanho físico da página. */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

export interface CanvasViewportSize {
	w: number;
	h: number;
}

export interface CanvasViewportApi {
	viewportRef: RefObject<HTMLDivElement | null>;
	/** Viewport used for rendering (updated locally once per frame). */
	view: Viewport;
	viewportSize: CanvasViewportSize;
	panning: boolean;
	spaceReady: boolean;
	/** Valor síncrono do espaço segurado (para o pointerdown). */
	isSpaceReady: () => boolean;
	zoom: number;
	toRel: (clientX: number, clientY: number) => { x: number; y: number };
	beginPan: (event: ReactPointerEvent) => void;
	movePan: (event: ReactPointerEvent) => void;
	endPan: (event: ReactPointerEvent) => void;
	fitToView: () => void;
	zoomBy: (factor: number) => void;
	zoomToPercent: (percent: number) => void;
}

interface PanState {
	pointerId: number;
	startX: number;
	startY: number;
	view: Viewport;
}

/** Larguras visíveis mínima/máxima para o viewport atual. */
function viewLimits(viewportWidth: number) {
	const minW =
		viewportWidth > 0
			? viewportWidth / (CERT_PAGE_WIDTH_PX * MAX_ZOOM)
			: 0.1;
	const maxW =
		viewportWidth > 0 ? viewportWidth / (CERT_PAGE_WIDTH_PX * MIN_ZOOM) : 4;
	return { minW, maxW };
}

/**
 * Estado e gestos do viewport do canvas (pan, zoom e medição).
 *
 * Atualizações contínuas (arrastar, roda) passam por `requestAnimationFrame`:
 * o ponteiro pode disparar centenas de eventos por segundo, mas o React
 * só precisa renderizar uma vez por frame. `viewRef` guarda sempre o valor
 * mais recente para os gestos seguintes não perderem deltas.
 *
 * O canvas é dono do viewport; componentes que precisam da posição viva
 * (barra flutuante, editor inline) consomem `CanvasViewContext`, sem
 * re-renderizar a página inteira.
 */
export function useCanvasViewport({
	isInteracting,
}: {
	/** Retorna true enquanto um arrasto de elemento/marquee está ativo. */
	isInteracting?: () => boolean;
} = {}): CanvasViewportApi {
	const viewportRef = useRef<HTMLDivElement | null>(null);
	const [liveView, setLiveView] = useState<Viewport>(() => fitView(CERT_PAD));
	const viewRef = useRef(liveView);
	const viewportSizeRef = useRef<CanvasViewportSize>({ w: 0, h: 0 });
	const viewModeRef = useRef<"fit" | "custom">("fit");
	const spaceReadyRef = useRef(false);
	const panRef = useRef<PanState | null>(null);
	const pendingViewRef = useRef<Viewport | null>(null);
	const frameRef = useRef<number | null>(null);
	const isInteractingRef = useRef(isInteracting);

	const [viewportSize, setViewportSize] = useState<CanvasViewportSize>({
		w: 0,
		h: 0,
	});
	const [spaceReady, setSpaceReady] = useState(false);
	const [panning, setPanning] = useState(false);

	useEffect(() => {
		viewportSizeRef.current = viewportSize;
		isInteractingRef.current = isInteracting;
	});

	const flushView = useCallback(() => {
		frameRef.current = null;
		const next = pendingViewRef.current;
		pendingViewRef.current = null;
		if (next) setLiveView(next);
	}, []);

	const scheduleView = useCallback(
		(next: Viewport) => {
			viewRef.current = next;
			pendingViewRef.current = next;
			if (frameRef.current !== null) return;
			frameRef.current = requestAnimationFrame(flushView);
		},
		[flushView],
	);

	const commitView = useCallback((next: Viewport) => {
		if (frameRef.current !== null) {
			cancelAnimationFrame(frameRef.current);
			frameRef.current = null;
		}
		pendingViewRef.current = null;
		viewRef.current = next;
		setLiveView(next);
	}, []);

	useEffect(
		() => () => {
			if (frameRef.current !== null) {
				cancelAnimationFrame(frameRef.current);
			}
		},
		[],
	);

	// Mede o viewport e mantém o "ajustar à tela" sincronizado. Fora do
	// modo fit, só reaplica o clamp para a página não sumir ao redimensionar.
	useEffect(() => {
		const el = viewportRef.current;
		if (!el) return;
		const update = () => {
			const rect = el.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			const nextSize = { w: rect.width, h: rect.height };
			viewportSizeRef.current = nextSize;
			setViewportSize(nextSize);
			if (viewModeRef.current === "fit") {
				commitView(fitView(CERT_PAD));
			} else {
				commitView(clampView(viewRef.current, viewLimits(rect.width)));
			}
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => observer.disconnect();
	}, [commitView]);

	// Wheel precisa de listener nativo não-passivo para poder chamar
	// preventDefault sem cair no aviso de listener passivo do React.
	useEffect(() => {
		const el = viewportRef.current;
		if (!el) return;
		const onWheel = (event: WheelEvent) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest("[data-canvas-ui]")) return;
			if (panRef.current || isInteractingRef.current?.()) return;
			const width = viewportSizeRef.current.w;
			if (width <= 0) return;
			const rect = el.getBoundingClientRect();
			const fx = (event.clientX - rect.left) / rect.width;
			const fy = (event.clientY - rect.top) / rect.height;
			const scale =
				event.deltaMode === 1
					? 16
					: event.deltaMode === 2
						? rect.height
						: 1;
			const rawDeltaY = event.deltaY * scale;

			if (event.ctrlKey || event.metaKey) {
				event.preventDefault();
				const factor = Math.exp(-rawDeltaY * 0.0025);
				const limits = viewLimits(width);
				viewModeRef.current = "custom";
				scheduleView(
					zoomAt(
						viewRef.current,
						factor,
						fx,
						fy,
						limits.minW,
						limits.maxW,
					),
				);
				return;
			}

			const current = viewRef.current;
			if (current.w >= 1 + CERT_PAD * 2 - 1e-6) {
				// A página inteira já está visível: deixa o scroll da
				// página funcionar normalmente.
				return;
			}
			event.preventDefault();
			viewModeRef.current = "custom";
			const deltaX =
				event.shiftKey && event.deltaX === 0
					? event.deltaY * scale
					: event.deltaX * scale;
			const deltaY =
				event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY * scale;
			const perPx = current.w / width;
			scheduleView(
				clampView(
					{
						...current,
						x: current.x + deltaX * perPx,
						y: current.y + deltaY * perPx,
					},
					viewLimits(width),
				),
			);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, [scheduleView]);

	// Segurar espaço arma o pan, mas nunca enquanto o foco está em um
	// campo editável ou botão. Usa `:hover` (e não só o estado) para
	// continuar funcionando mesmo quando o ponteiro entrou no canvas sem
	// disparar `pointerenter` (ex.: página carregada com o mouse em cima).
	useEffect(() => {
		const isTypingTarget = (target: EventTarget | null) => {
			const el = target as HTMLElement | null;
			return Boolean(
				el?.closest(
					"input, textarea, select, button, [contenteditable='true'], [role='textbox']",
				),
			);
		};
		const isHoveringCanvas = () =>
			viewportRef.current?.matches(":hover") ?? false;
		const down = (event: KeyboardEvent) => {
			if (event.code !== "Space") return;
			if (isTypingTarget(event.target) || !isHoveringCanvas()) return;
			// Impede o scroll padrão mesmo nos repeats: sem isso, o
			// navegador "puxa" a página enquanto o usuário segura espaço.
			event.preventDefault();
			if (event.repeat) return;
			spaceReadyRef.current = true;
			setSpaceReady(true);
		};
		const up = (event: KeyboardEvent) => {
			if (event.code !== "Space") return;
			if (spaceReadyRef.current) event.preventDefault();
			spaceReadyRef.current = false;
			setSpaceReady(false);
		};
		const blur = () => {
			spaceReadyRef.current = false;
			setSpaceReady(false);
		};
		window.addEventListener("keydown", down, { capture: true });
		window.addEventListener("keyup", up, { capture: true });
		window.addEventListener("blur", blur);
		return () => {
			window.removeEventListener("keydown", down, { capture: true });
			window.removeEventListener("keyup", up, { capture: true });
			window.removeEventListener("blur", blur);
		};
	}, []);

	const beginPan = useCallback((event: ReactPointerEvent) => {
		if (event.button !== 0 && event.button !== 1) return;
		event.preventDefault();
		event.stopPropagation();
		const el = viewportRef.current;
		if (!el) return;
		panRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			view: viewRef.current,
		};
		viewModeRef.current = "custom";
		setPanning(true);
		el.setPointerCapture(event.pointerId);
	}, []);

	const movePan = useCallback(
		(event: ReactPointerEvent) => {
			const pan = panRef.current;
			if (!pan || pan.pointerId !== event.pointerId) return;
			event.preventDefault();
			const width = viewportSizeRef.current.w;
			if (width <= 0) return;
			scheduleView(
				clampView(
					panByPixels(
						pan.view,
						event.clientX - pan.startX,
						event.clientY - pan.startY,
						width,
					),
					viewLimits(width),
				),
			);
		},
		[scheduleView],
	);

	const endPan = useCallback(
		(event: ReactPointerEvent) => {
			const pan = panRef.current;
			if (!pan || pan.pointerId !== event.pointerId) return;
			panRef.current = null;
			setPanning(false);
			const el = viewportRef.current;
			if (el?.hasPointerCapture(event.pointerId)) {
				el.releasePointerCapture(event.pointerId);
			}
			// Aplica o último frame imediatamente ao soltar o ponteiro.
			flushView();
		},
		[flushView],
	);

	const fitToView = useCallback(() => {
		viewModeRef.current = "fit";
		commitView(fitView(CERT_PAD));
	}, [commitView]);

	const zoomBy = useCallback(
		(factor: number) => {
			const width = viewportSizeRef.current.w;
			const limits = viewLimits(width);
			viewModeRef.current = "custom";
			commitView(
				zoomAt(
					viewRef.current,
					factor,
					0.5,
					0.5,
					limits.minW,
					limits.maxW,
				),
			);
		},
		[commitView],
	);

	const zoomToPercent = useCallback(
		(percent: number) => {
			const width = viewportSizeRef.current.w;
			if (width <= 0) return;
			const targetW = widthForZoom(percent, width, CERT_PAGE_WIDTH_PX);
			const limits = viewLimits(width);
			const current = viewRef.current;
			viewModeRef.current = "custom";
			commitView(
				zoomAt(
					current,
					current.w / targetW,
					0.5,
					0.5,
					limits.minW,
					limits.maxW,
				),
			);
		},
		[commitView],
	);

	const toRel = useCallback((clientX: number, clientY: number) => {
		const el = viewportRef.current;
		if (!el) return { x: 0, y: 0 };
		const rect = el.getBoundingClientRect();
		return viewToPage(
			viewRef.current,
			(clientX - rect.left) / rect.width,
			(clientY - rect.top) / rect.height,
		);
	}, []);

	const isSpaceReady = useCallback(() => spaceReadyRef.current, []);

	return {
		viewportRef,
		view: liveView,
		viewportSize,
		panning,
		spaceReady,
		isSpaceReady,
		zoom: zoomPercent(liveView, viewportSize.w, CERT_PAGE_WIDTH_PX),
		toRel,
		beginPan,
		movePan,
		endPan,
		fitToView,
		zoomBy,
		zoomToPercent,
	};
}
