"use client";

import {
	useMemo,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
	type ReactNode,
} from "react";

import { Maximize2, Minus, Plus } from "lucide-react";

import { moveRelRect, viewBoxOf } from "@verific/document-editor";
import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import { Button } from "@/components/ui/button";

import { useStableCallback } from "@/hooks/use-stable-callback";
import {
	CERT_ASPECT as ASPECT,
	elementRawText,
} from "@/lib/certificates/canvas-geometry";
import {
	fontRequirementsForWeights,
	useCertificateMeasure,
} from "@/lib/certificates/text-measure";

import { CanvasChrome, CanvasHitboxes } from "./canvas-chrome";
import {
	CanvasArtwork,
	CanvasContent,
	CanvasDefs,
	CanvasGrid,
	type CanvasSignaturePreview,
} from "./canvas-content";
import { CanvasViewProvider } from "./canvas-view-context";
import { SelectionOverlay } from "./selection-overlay";
import { useCanvasBoxModeSync } from "./use-canvas-box-mode-sync";
import { useCanvasInteractions } from "./use-canvas-interactions";
import { useCanvasViewport } from "./use-canvas-viewport";

export function CertificateCanvas({
	layout,
	selectedIds,
	onSelect,
	onSelectMany,
	onPatch,
	onContextMenu,
	onEditText,
	editingId,
	showGrid = true,
	gridStep = 0.02,
	signaturePreviews,
	children,
}: {
	layout: CertificateTemplateLayout;
	selectedIds: string[];
	onSelect: (id: string | null, additive?: boolean) => void;
	onSelectMany?: (ids: string[]) => void;
	onPatch: (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory?: boolean,
	) => void;
	onContextMenu?: (event: ReactMouseEvent, elementId: string | null) => void;
	onEditText?: (elementId: string) => void;
	editingId?: string | null;
	showGrid?: boolean;
	gridStep?: number;
	/** Nome, cargo e origem das assinaturas da biblioteca, por id. */
	signaturePreviews?: Map<string, CanvasSignaturePreview>;
	/** Overlays posicionados no viewport vivo (barra e editor inline). */
	children?: ReactNode;
}) {
	const svgRef = useRef<SVGSVGElement | null>(null);
	const skipBoxResizeRef = useRef<Set<string>>(new Set());
	const busyRef = useRef(false);
	const [hoverId, setHoverId] = useState<string | null>(null);

	const requirements = useMemo(
		() =>
			fontRequirementsForWeights(
				layout.elements
					.filter(
						(element) =>
							element.enabled &&
							(element.type === "text" ||
								element.type === "dynamic_field" ||
								element.type === "verification"),
					)
					.map((element) => ({
						family: element.family || "Poppins",
						weight: element.weight,
						// O texto decide quais pesos carregar: um bloco com
						// `{300}` precisa da face leve, um só com `**` não.
						text: elementRawText(element),
					})),
			),
		[layout.elements],
	);
	const { measure, error: measureError } =
		useCertificateMeasure(requirements);

	const {
		viewportRef,
		view: liveView,
		viewportSize,
		panning,
		spaceReady,
		isSpaceReady,
		zoom,
		toRel,
		beginPan,
		movePan,
		endPan,
		fitToView,
		zoomBy,
		zoomToPercent,
	} = useCanvasViewport({
		isInteracting: () => busyRef.current,
	});
	const viewportWidth = viewportSize.w;
	const unit = liveView.w / (viewportWidth > 0 ? viewportWidth : 1000);

	const focusCanvas = useStableCallback(() => {
		svgRef.current?.focus({ preventScroll: true });
	});

	const interactions = useCanvasInteractions({
		layout,
		selectedIds,
		onSelect,
		onSelectMany,
		onPatch,
		showGrid,
		gridStep,
		unit,
		toRel,
		viewportRef,
		focusCanvas,
		onActiveChange: (active) => {
			busyRef.current = active;
		},
		skipBoxResizeRef,
	});

	useCanvasBoxModeSync({
		elements: layout.elements,
		measure,
		onPatch,
		skipBoxResizeRef,
	});

	const onDoubleClickElement = useStableCallback(
		(event: ReactMouseEvent, id: string) => {
			event.stopPropagation();
			const element = layout.elements.find((item) => item.id === id);
			if (element && !element.locked) onEditText?.(id);
		},
	);
	const onContextMenuElement = useStableCallback(
		(event: ReactMouseEvent, id: string) => {
			onContextMenu?.(event, id);
		},
	);
	const onHoverEnter = useStableCallback((id: string) => {
		setHoverId(id);
	});
	const onHoverLeave = useStableCallback((id: string) => {
		setHoverId((current) => (current === id ? null : current));
	});

	const visibleElements = useMemo(
		() => layout.elements.filter((element) => element.enabled),
		[layout.elements],
	);
	const selectedElements = useMemo(
		() =>
			visibleElements.filter((element) =>
				selectedIds.includes(element.id),
			),
		[visibleElements, selectedIds],
	);
	const singleSelected: CertificateTemplateElement | null =
		selectedElements.length === 1 ? (selectedElements[0] ?? null) : null;

	const frame = viewBoxOf(liveView, ASPECT);

	const onKeyDown = (event: ReactKeyboardEvent) => {
		if (event.key === "Escape") {
			interactions.cancel();
			onSelect(null);
			return;
		}
		if (
			!event.ctrlKey &&
			!event.metaKey &&
			!event.altKey &&
			(event.key === "+" ||
				event.key === "=" ||
				event.key === "-" ||
				event.key === "_" ||
				event.key === "0" ||
				event.key === "1")
		) {
			event.preventDefault();
			if (event.key === "+" || event.key === "=") zoomBy(1.25);
			else if (event.key === "-" || event.key === "_") {
				zoomBy(1 / 1.25);
			} else if (event.key === "0") fitToView();
			else zoomToPercent(100);
			return;
		}
		if (selectedIds.length === 0) return;
		const step = event.shiftKey ? 0.02 : 0.005;
		let dx = 0;
		let dy = 0;
		if (event.key === "ArrowLeft") dx = -step;
		else if (event.key === "ArrowRight") dx = step;
		else if (event.key === "ArrowUp") dy = -step;
		else if (event.key === "ArrowDown") dy = step;
		else return;
		event.preventDefault();
		const lockedIds = new Set(
			layout.elements
				.filter((item) => item.locked)
				.map((item) => item.id),
		);
		const ids = selectedIds.filter((id) => !lockedIds.has(id));
		if (ids.length === 0) return;
		onPatch((draft) => {
			for (const id of ids) {
				const target = draft.elements.find((item) => item.id === id);
				if (!target) continue;
				const next = moveRelRect(
					{
						x: target.x,
						y: target.y,
						w: target.w,
						h: target.h,
					},
					dx,
					dy,
				);
				target.x = next.x;
				target.y = next.y;
			}
		}, true);
	};

	return (
		<CanvasViewProvider value={liveView}>
			<div
				ref={viewportRef}
				className="relative w-full touch-none overflow-hidden rounded-md bg-slate-200 select-none"
				style={{
					aspectRatio: "297 / 210",
					containerType: "inline-size",
					cursor: panning
						? "grabbing"
						: spaceReady
							? "grab"
							: undefined,
				}}
				onPointerDownCapture={(event) => {
					const target = event.target as HTMLElement | null;
					if (target?.closest("[data-canvas-ui]")) return;
					if (
						event.button === 1 ||
						(event.button === 0 && isSpaceReady())
					) {
						beginPan(event);
					}
				}}
				onMouseDown={(event) => {
					// Evita o autoscroll do botão do meio antes do pan.
					if (event.button === 1) event.preventDefault();
				}}
				onPointerMove={(event) => {
					movePan(event);
					interactions.move(event);
				}}
				onPointerUp={(event) => {
					endPan(event);
					interactions.end(event);
				}}
				onPointerCancel={(event) => {
					endPan(event);
					interactions.cancel();
				}}
			>
				<div className="absolute inset-0 overflow-hidden rounded-md">
					<svg
						ref={svgRef}
						viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`}
						className="block h-full w-full touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
						onPointerDown={interactions.beginMarquee}
						onContextMenu={(event) => {
							onContextMenu?.(event, null);
						}}
						onKeyDown={onKeyDown}
						// oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- svg tem role=application e trata setas do teclado; foco é funcional
						tabIndex={0}
						role="application"
						aria-label="Editor do certificado (setas movem, Shift+clique seleciona vários, espaço arrasta, +/- zoom)"
					>
						<CanvasDefs elements={layout.elements} />
						<CanvasArtwork artworkUrl={layout.artworkUrl} />
						<CanvasGrid
							showGrid={showGrid}
							gridStep={gridStep}
							unit={unit}
						/>
						<CanvasContent
							elements={layout.elements}
							measure={measure}
							editingId={editingId}
							unit={unit}
							signaturePreviews={signaturePreviews}
						/>
						<CanvasHitboxes
							elements={layout.elements}
							selectedIds={selectedIds}
							hoverId={hoverId}
							panning={panning}
							spaceReady={spaceReady}
							unit={unit}
							onBegin={interactions.beginDrag}
							onDoubleClick={onDoubleClickElement}
							onContextMenu={onContextMenuElement}
							onHoverEnter={onHoverEnter}
							onHoverLeave={onHoverLeave}
						/>
						<CanvasChrome
							selectedElements={selectedElements}
							guides={interactions.guides}
							marquee={interactions.marquee}
							unit={unit}
							frame={frame}
							measure={measure}
							measureError={measureError}
						/>
					</svg>
				</div>
				<div
					data-canvas-ui
					className="bg-background/95 absolute right-2 bottom-2 z-30 flex items-center gap-1 rounded-md border p-1 shadow-md backdrop-blur"
					onPointerDown={(event) => event.stopPropagation()}
					onDoubleClick={(event) => event.stopPropagation()}
					onContextMenu={(event) => event.stopPropagation()}
				>
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						title="Reduzir zoom (-)"
						aria-label="Reduzir zoom"
						onClick={() => zoomBy(1 / 1.25)}
					>
						<Minus className="size-4" />
					</Button>
					<span
						className="text-muted-foreground min-w-12 text-center text-xs tabular-nums"
						aria-live="polite"
					>
						{viewportWidth > 0 ? `${Math.round(zoom)}%` : "—"}
					</span>
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						title="Aumentar zoom (+)"
						aria-label="Aumentar zoom"
						onClick={() => zoomBy(1.25)}
					>
						<Plus className="size-4" />
					</Button>
					<Button
						type="button"
						size="icon-sm"
						variant="ghost"
						title="Ajustar à tela (0)"
						aria-label="Ajustar à tela"
						onClick={fitToView}
					>
						<Maximize2 className="size-4" />
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						className="h-8 px-1.5 text-xs tabular-nums"
						title="100% (tamanho real)"
						aria-label="Zoom 100% (tamanho real)"
						onClick={() => zoomToPercent(100)}
					>
						100%
					</Button>
				</div>
				{singleSelected ? (
					<SelectionOverlay
						element={singleSelected}
						view={liveView}
						panning={panning}
						spaceReady={spaceReady}
						onResizeStart={interactions.beginDrag}
					/>
				) : null}
				{children}
			</div>
		</CanvasViewProvider>
	);
}
