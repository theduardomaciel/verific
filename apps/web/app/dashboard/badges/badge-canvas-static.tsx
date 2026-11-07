"use client";

import { memo, useMemo, type ReactNode } from "react";

import type { BadgeLayout, DisplayPrimitive } from "@verific/document-editor";

import { C_FREE } from "./badge-canvas-constants";
import { PrimitiveLayer } from "./preview";

import type { BadgeFreeArea } from "./badge-canvas-geometry";
import type { MmRect } from "./badge-canvas-types";

export function Outline({
	r,
	rx = 0,
	color,
	width,
	dash,
	haloWidth,
}: {
	r: MmRect;
	rx?: number;
	color: string;
	width: number;
	dash?: string;
	haloWidth?: number;
}) {
	return (
		<g pointerEvents="none" fill="none">
			<rect
				x={r.x}
				y={r.y}
				width={r.w}
				height={r.h}
				rx={rx}
				stroke="#fff"
				strokeOpacity={0.9}
				strokeWidth={haloWidth ?? width + 2.5}
				vectorEffect="non-scaling-stroke"
			/>
			<rect
				x={r.x}
				y={r.y}
				width={r.w}
				height={r.h}
				rx={rx}
				stroke={color}
				strokeWidth={width}
				strokeDasharray={dash}
				vectorEffect="non-scaling-stroke"
			/>
		</g>
	);
}

export const BadgeBackdrop = memo(function BadgeBackdrop({
	artworkUrl,
	artworkKind,
	mode,
	badgeW,
	badgeH,
}: {
	artworkUrl: string;
	artworkKind: BadgeLayout["artworkKind"];
	mode: BadgeLayout["mode"];
	badgeW: number;
	badgeH: number;
}) {
	return (
		<>
			<rect
				x={0}
				y={0}
				width={badgeW}
				height={badgeH}
				fill="#fff"
				pointerEvents="none"
			/>
			{artworkUrl && artworkKind !== "pdf" ? (
				<image
					href={artworkUrl}
					x={0}
					y={0}
					width={badgeW}
					height={badgeH}
					preserveAspectRatio="none"
					opacity={mode === "full" ? 1 : 0.45}
					pointerEvents="none"
				/>
			) : null}
			{artworkUrl && artworkKind === "pdf" ? (
				<g opacity={mode === "full" ? 1 : 0.45} pointerEvents="none">
					<rect
						x={0}
						y={0}
						width={badgeW}
						height={badgeH}
						fill="#f1f5f9"
					/>
					<text
						x={badgeW / 2}
						y={badgeH / 2}
						textAnchor="middle"
						fontSize="4px"
						fill="#64748b"
					>
						Arte PDF
					</text>
				</g>
			) : null}
			{mode === "data-only" && artworkUrl ? (
				<g pointerEvents="none">
					<rect
						x={0}
						y={0}
						width={badgeW}
						height={5}
						fill="#f59e0b"
					/>
					<text
						x={badgeW / 2}
						y={3.6}
						textAnchor="middle"
						fontSize="2.8px"
						fontWeight={700}
						fill="#000"
					>
						REFERÊNCIA — NÃO IMPRIME
					</text>
				</g>
			) : null}
		</>
	);
});

export const BadgeFreeAreaFill = memo(function BadgeFreeAreaFill({
	freeArea,
	background,
	mode,
}: {
	freeArea: BadgeFreeArea;
	background: string;
	mode: BadgeLayout["mode"];
}) {
	return (
		<>
			<rect
				x={freeArea.x}
				y={freeArea.y}
				width={freeArea.w}
				height={freeArea.h}
				rx={freeArea.radius}
				fill={background}
				opacity={mode === "full" ? 1 : 0.75}
				pointerEvents="none"
			/>
			<rect
				x={freeArea.x}
				y={freeArea.y}
				width={freeArea.w}
				height={freeArea.h}
				rx={freeArea.radius}
				fill={C_FREE}
				fillOpacity={0.07}
				pointerEvents="none"
			/>
		</>
	);
});

export const BadgeGrid = memo(function BadgeGrid({
	showGrid,
	gridSizeMm,
	badgeW,
	badgeH,
}: {
	showGrid: boolean;
	gridSizeMm: number;
	badgeW: number;
	badgeH: number;
}) {
	const lines = useMemo(() => {
		if (!showGrid || gridSizeMm <= 0) return null;
		const next: ReactNode[] = [];
		for (let x = gridSizeMm; x < badgeW; x += gridSizeMm) {
			next.push(
				<line
					key={`v${x}`}
					x1={x}
					y1={0}
					x2={x}
					y2={badgeH}
					stroke="#64748b"
					strokeOpacity={0.22}
					strokeWidth={1}
					vectorEffect="non-scaling-stroke"
				/>,
			);
		}
		for (let y = gridSizeMm; y < badgeH; y += gridSizeMm) {
			next.push(
				<line
					key={`h${y}`}
					x1={0}
					y1={y}
					x2={badgeW}
					y2={y}
					stroke="#64748b"
					strokeOpacity={0.22}
					strokeWidth={1}
					vectorEffect="non-scaling-stroke"
				/>,
			);
		}
		return next;
	}, [showGrid, gridSizeMm, badgeW, badgeH]);

	return <g pointerEvents="none">{lines}</g>;
});

export const BadgeFreeAreaBorder = memo(function BadgeFreeAreaBorder({
	freeArea,
}: {
	freeArea: BadgeFreeArea;
}) {
	if (freeArea.padding <= 0) return null;
	return (
		<rect
			x={freeArea.x + freeArea.padding}
			y={freeArea.y + freeArea.padding}
			width={Math.max(freeArea.w - freeArea.padding * 2, 0)}
			height={Math.max(freeArea.h - freeArea.padding * 2, 0)}
			fill="none"
			stroke={C_FREE}
			strokeOpacity={0.5}
			strokeWidth={1}
			strokeDasharray="2 3"
			vectorEffect="non-scaling-stroke"
			pointerEvents="none"
		/>
	);
});

export const BadgeContent = memo(function BadgeContent({
	primitives,
}: {
	primitives: DisplayPrimitive[] | null;
}) {
	if (!primitives) return null;
	return (
		<g pointerEvents="none">
			<PrimitiveLayer primitives={primitives} />
		</g>
	);
});

export const BadgeOutlines = memo(function BadgeOutlines({
	badgeW,
	badgeH,
	freeArea,
}: {
	badgeW: number;
	badgeH: number;
	freeArea: BadgeFreeArea;
}) {
	return (
		<>
			<Outline
				r={{ x: 0, y: 0, w: badgeW, h: badgeH }}
				color="#334155"
				width={1.5}
				haloWidth={0.01}
			/>
			<Outline
				r={freeArea}
				rx={freeArea.radius}
				color={C_FREE}
				width={2}
				dash="7 4"
			/>
		</>
	);
});
