"use client";

import {
	useCallback,
	useEffect,
	useRef,
	useState,
	type KeyboardEvent as ReactKeyboardEvent,
	type MouseEvent as ReactMouseEvent,
} from "react";

import type { BadgeLayout, DisplayPrimitive } from "@verific/document-editor";

import { useStableCallback } from "@/hooks/use-stable-callback";

import { BADGE_PAD_MM, C_WORKSPACE } from "./badge-canvas-constants";
import { BadgeChrome, BadgeHitboxes } from "./badge-canvas-selection";
import {
	BadgeBackdrop,
	BadgeContent,
	BadgeFreeAreaBorder,
	BadgeFreeAreaFill,
	BadgeGrid,
	BadgeOutlines,
} from "./badge-canvas-static";
import { useBadgeCanvasInteractions } from "./use-badge-canvas-interactions";

import type { SnapSettings } from "./badge-canvas-types";

interface Props {
	layout: BadgeLayout;
	sample: { name: string; fields: Record<string, string> };
	/** Mesma display list da prévia/PDF (null enquanto as fontes carregam). */
	primitives: DisplayPrimitive[] | null;
	fieldLabels: Map<string, string>;
	selectedIds: string[];
	onSelect: (id: string | null, additive?: boolean) => void;
	onSelectMany?: (ids: string[]) => void;
	onContextMenu?: (event: ReactMouseEvent, itemId: string | null) => void;
	/** pushHistory=true snapshots undo before applying. */
	onPatch: (fn: (draft: BadgeLayout) => void, pushHistory?: boolean) => void;
	snap: SnapSettings;
	showGrid: boolean;
}

export function BadgeCanvas({
	layout,
	sample,
	primitives,
	fieldLabels,
	selectedIds,
	onSelect,
	onSelectMany,
	onContextMenu,
	onPatch,
	snap,
	showGrid,
}: Props) {
	const svgRef = useRef<SVGSVGElement | null>(null);
	const [hoverId, setHoverId] = useState<string | null>(null);
	const [pxPerMm, setPxPerMm] = useState(4);

	const { badgeW: W, badgeH: H, freeArea: F } = layout;
	const VW = W + BADGE_PAD_MM * 2;
	const VH = H + BADGE_PAD_MM * 2;

	// Escala real em tela: handles, traços e textos de UI ficam constantes em px.
	useEffect(() => {
		const el = svgRef.current;
		if (!el) return;
		const update = () => {
			const width = el.getBoundingClientRect().width;
			if (width > 0) setPxPerMm(width / (W + BADGE_PAD_MM * 2));
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => observer.disconnect();
	}, [W]);

	const toMm = useCallback(
		(clientX: number, clientY: number) => {
			const el = svgRef.current;
			if (!el) return { x: 0, y: 0 };
			const rect = el.getBoundingClientRect();
			return {
				x: ((clientX - rect.left) / rect.width) * VW - BADGE_PAD_MM,
				y: ((clientY - rect.top) / rect.height) * VH - BADGE_PAD_MM,
			};
		},
		[VW, VH],
	);

	const interactions = useBadgeCanvasInteractions({
		layout,
		selectedIds,
		onSelect,
		onSelectMany,
		onPatch,
		snap,
		pxPerMm,
		toMm,
		svgRef,
	});

	const onContextMenuItem = useStableCallback(
		(event: ReactMouseEvent, id: string | null) => {
			onContextMenu?.(event, id);
		},
	);
	const onHoverEnter = useStableCallback((id: string) => {
		setHoverId(id);
	});
	const onHoverLeave = useStableCallback((id: string) => {
		setHoverId((current) => (current === id ? null : current));
	});

	const onKeyDown = (event: ReactKeyboardEvent) => {
		if (event.key === "Escape") {
			interactions.cancel();
			onSelect(null);
			return;
		}
		if (selectedIds.length === 0) return;
		const step = event.shiftKey ? 5 : 1;
		let dx = 0;
		let dy = 0;
		if (event.key === "ArrowLeft") dx = -step;
		else if (event.key === "ArrowRight") dx = step;
		else if (event.key === "ArrowUp") dy = -step;
		else if (event.key === "ArrowDown") dy = step;
		else return;
		event.preventDefault();
		interactions.nudge(dx, dy);
	};

	return (
		<svg
			ref={svgRef}
			viewBox={`${-BADGE_PAD_MM} ${-BADGE_PAD_MM} ${VW} ${VH}`}
			className="mx-auto h-auto w-full touch-none rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
			style={{
				background: C_WORKSPACE,
				// Limita a ALTURA pela viewport: largura máx = altura útil × proporção.
				// 18rem ≈ cabeçalho da página + card + dica abaixo; mínimo de 320px.
				maxWidth: `max(320px, calc((100svh - 12rem) * ${VW / VH}))`,
			}}
			onPointerMove={interactions.move}
			onPointerUp={interactions.end}
			onPointerCancel={interactions.cancel}
			onPointerDown={interactions.beginMarquee}
			onContextMenu={(event) => onContextMenu?.(event, null)}
			onKeyDown={onKeyDown}
			// oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- svg tem role="application" e trata setas do teclado; foco é funcional.
			tabIndex={0}
			role="application"
			aria-label="Editor do crachá (setas movem o item selecionado)"
		>
			<BadgeBackdrop
				artworkUrl={layout.artworkUrl}
				artworkKind={layout.artworkKind}
				mode={layout.mode}
				badgeW={W}
				badgeH={H}
			/>
			<BadgeFreeAreaFill
				freeArea={F}
				background={layout.freeAreaBg}
				mode={layout.mode}
			/>
			<BadgeGrid
				showGrid={showGrid}
				gridSizeMm={snap.gridSizeMm}
				badgeW={W}
				badgeH={H}
			/>
			<BadgeFreeAreaBorder freeArea={F} />
			<BadgeContent primitives={primitives} />
			<BadgeOutlines badgeW={W} badgeH={H} freeArea={F} />
			<BadgeHitboxes
				items={layout.items}
				selectedIds={selectedIds}
				hoverId={hoverId}
				freeArea={F}
				fieldLabels={fieldLabels}
				sample={sample}
				hasPrimitives={primitives !== null}
				pxPerMm={pxPerMm}
				onBegin={interactions.beginDrag}
				onContextMenu={onContextMenuItem}
				onHoverEnter={onHoverEnter}
				onHoverLeave={onHoverLeave}
			/>
			<BadgeChrome
				items={layout.items}
				selectedIds={selectedIds}
				freeArea={F}
				badgeW={W}
				badgeH={H}
				pxPerMm={pxPerMm}
				guides={interactions.guides}
				marquee={interactions.marquee}
				fieldLabels={fieldLabels}
				onBegin={interactions.beginDrag}
			/>
		</svg>
	);
}
