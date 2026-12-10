"use client";

import {
	memo,
	useMemo,
	type MouseEvent as ReactMouseEvent,
	type PointerEvent as ReactPointerEvent,
} from "react";

import {
	unionRects,
	type Guide,
	type RelRect,
	type ResizeHandle,
} from "@verific/document-editor";
import type { CertificateTemplateElement } from "@verific/drizzle/certificate-template";

import {
	CERT_ASPECT as ASPECT,
	toViewUnits,
} from "@/lib/certificates/canvas-geometry";

import { ScaledSvgText } from "./canvas-text";

import type { CertificateMeasure } from "@/lib/certificates/text-measure";

interface HitboxHandlers {
	onBegin: (
		event: ReactPointerEvent,
		id: string,
		mode: "move" | "resize",
		handle?: ResizeHandle | null,
	) => void;
	onDoubleClick: (event: ReactMouseEvent, id: string) => void;
	onContextMenu: (event: ReactMouseEvent, id: string) => void;
	onHoverEnter: (id: string) => void;
	onHoverLeave: (id: string) => void;
}

export const CanvasHitboxes = memo(function CanvasHitboxes({
	elements,
	selectedIds,
	hoverId,
	panning,
	spaceReady,
	unit,
	onBegin,
	onDoubleClick,
	onContextMenu,
	onHoverEnter,
	onHoverLeave,
}: {
	elements: readonly CertificateTemplateElement[];
	selectedIds: readonly string[];
	hoverId: string | null;
	panning: boolean;
	spaceReady: boolean;
	unit: number;
} & HitboxHandlers) {
	const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
	const visible = useMemo(
		() => elements.filter((element) => element.enabled),
		[elements],
	);
	const ordered = useMemo(
		() => [
			...visible.filter((element) => !selected.has(element.id)),
			...visible.filter((element) => selected.has(element.id)),
		],
		[visible, selected],
	);

	return (
		<g>
			{ordered.map((element) => {
				const box = {
					x: element.x,
					y: toViewUnits(element.y),
					w: element.w,
					h: toViewUnits(element.h),
				};
				const isSelected = selected.has(element.id);
				const hovered = element.id === hoverId && !isSelected;
				return (
					<g
						key={`hit-${element.id}`}
						style={{
							cursor: panning
								? "grabbing"
								: spaceReady
									? "grab"
									: element.locked
										? "default"
										: "move",
						}}
						onPointerDown={(event) =>
							onBegin(event, element.id, "move")
						}
						onDoubleClick={(event) =>
							onDoubleClick(event, element.id)
						}
						onContextMenu={(event) =>
							onContextMenu(event, element.id)
						}
						onPointerEnter={() => onHoverEnter(element.id)}
						onPointerLeave={() => onHoverLeave(element.id)}
					>
						<rect
							x={box.x}
							y={box.y}
							width={box.w}
							height={box.h}
							fill={hovered ? "#2563eb" : "transparent"}
							fillOpacity={hovered ? 0.06 : 0}
						/>
						<rect
							x={box.x}
							y={box.y}
							width={box.w}
							height={box.h}
							fill="none"
							stroke={isSelected ? "#2563eb" : "#475569"}
							strokeOpacity={isSelected ? 1 : hovered ? 0.9 : 0.5}
							strokeWidth={isSelected ? 3 * unit : 1.5 * unit}
							strokeDasharray={
								isSelected
									? undefined
									: `${8 * unit} ${6 * unit}`
							}
							pointerEvents="none"
						/>
					</g>
				);
			})}
		</g>
	);
});

export const CanvasChrome = memo(function CanvasChrome({
	selectedElements,
	guides,
	marquee,
	unit,
	frame,
	measure,
	measureError,
}: {
	selectedElements: readonly CertificateTemplateElement[];
	guides: readonly Guide[];
	marquee: RelRect | null;
	unit: number;
	frame: { x: number; y: number; w: number; h: number };
	measure: CertificateMeasure | null;
	measureError: string | null;
}) {
	const selectionGroup =
		selectedElements.length > 1
			? unionRects(
					selectedElements.map((element) => ({
						x: element.x,
						y: element.y,
						w: element.w,
						h: element.h,
					})),
				)
			: null;

	return (
		<>
			<g pointerEvents="none">
				{selectedElements.map((element) => (
					<rect
						key={`outline-${element.id}`}
						x={element.x}
						y={toViewUnits(element.y)}
						width={element.w}
						height={toViewUnits(element.h)}
						fill="none"
						stroke="#2563eb"
						strokeWidth={3 * unit}
					/>
				))}
			</g>

			{selectionGroup ? (
				<rect
					x={selectionGroup.x}
					y={toViewUnits(selectionGroup.y)}
					width={selectionGroup.w}
					height={toViewUnits(selectionGroup.h)}
					fill="none"
					stroke="#2563eb"
					strokeWidth={2 * unit}
					strokeDasharray={`${12 * unit} ${8 * unit}`}
					pointerEvents="none"
				/>
			) : null}

			<g pointerEvents="none">
				{guides.map((guide, index) =>
					guide.axis === "v" ? (
						<line
							key={`v-${index}`}
							x1={guide.position}
							y1={frame.y}
							x2={guide.position}
							y2={frame.y + frame.h}
							stroke="#f43f5e"
							strokeWidth={1.5 * unit}
							strokeDasharray={`${12 * unit} ${8 * unit}`}
						/>
					) : (
						<line
							key={`h-${index}`}
							x1={frame.x}
							y1={toViewUnits(guide.position)}
							x2={frame.x + frame.w}
							y2={toViewUnits(guide.position)}
							stroke="#f43f5e"
							strokeWidth={1.5 * unit}
							strokeDasharray={`${12 * unit} ${8 * unit}`}
						/>
					),
				)}
			</g>

			{marquee ? (
				<rect
					x={marquee.x}
					y={toViewUnits(marquee.y)}
					width={marquee.w}
					height={toViewUnits(marquee.h)}
					fill="#2563eb"
					fillOpacity={0.08}
					stroke="#2563eb"
					strokeWidth={2 * unit}
					strokeDasharray={`${10 * unit} ${8 * unit}`}
					pointerEvents="none"
				/>
			) : null}

			{measureError ? (
				<ScaledSvgText
					x={0.5}
					y={1 / ASPECT - 0.01}
					textAnchor="middle"
					fontSize={0.018}
					fill="#b91c1c"
				>
					Falha ao carregar fontes: {measureError}
				</ScaledSvgText>
			) : !measure ? (
				<ScaledSvgText
					x={0.5}
					y={1 / ASPECT - 0.01}
					textAnchor="middle"
					fontSize={0.018}
					fill="#64748b"
				>
					Carregando fontes…
				</ScaledSvgText>
			) : null}
		</>
	);
});
