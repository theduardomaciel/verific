"use client";

import { memo, useMemo, type MouseEvent as ReactMouseEvent } from "react";

import {
	RESIZE_CORNER_KEYS,
	RESIZE_HANDLES,
	unionRects,
	type BadgeItem,
	type Guide,
	type ResizeHandle,
} from "@verific/document-editor";

import {
	BADGE_PAD_MM,
	C_FREE,
	C_GUIDE,
	C_ITEM,
	C_ITEM_IDLE,
	HANDLE_HIT_PX,
	HANDLE_PX,
} from "./badge-canvas-constants";
import {
	badgeItemAbs,
	itemLabel,
	itemNeedsLabel,
	type BadgeFreeArea,
} from "./badge-canvas-geometry";
import { Outline } from "./badge-canvas-static";

import type { BadgeBeginHandler, MmRect } from "./badge-canvas-types";

export const BadgeHitboxes = memo(function BadgeHitboxes({
	items,
	selectedIds,
	hoverId,
	freeArea,
	fieldLabels,
	sample,
	hasPrimitives,
	pxPerMm,
	onBegin,
	onContextMenu,
	onHoverEnter,
	onHoverLeave,
}: {
	items: readonly BadgeItem[];
	selectedIds: readonly string[];
	hoverId: string | null;
	freeArea: BadgeFreeArea;
	fieldLabels: Map<string, string>;
	sample: { name: string; fields: Record<string, string> };
	hasPrimitives: boolean;
	pxPerMm: number;
	onBegin: BadgeBeginHandler;
	onContextMenu?: (event: ReactMouseEvent, itemId: string | null) => void;
	onHoverEnter: (id: string) => void;
	onHoverLeave: (id: string) => void;
}) {
	const selected = useMemo(() => new Set(selectedIds), [selectedIds]);
	const enabled = useMemo(
		() => items.filter((item) => item.enabled),
		[items],
	);
	const ordered = useMemo(
		() => [
			...enabled.filter((item) => !selected.has(item.id)),
			...enabled.filter((item) => selected.has(item.id)),
		],
		[enabled, selected],
	);
	const px = (n: number) => n / pxPerMm;

	return (
		<g>
			{ordered.map((item) => {
				const abs = badgeItemAbs(item, freeArea);
				const isSelected = selected.has(item.id);
				const hovered = item.id === hoverId && !isSelected;
				const showLabel = itemNeedsLabel(item, sample, hasPrimitives);
				return (
					<g
						key={item.id}
						style={{ cursor: "move" }}
						onPointerDown={(event) =>
							onBegin(event, item.id, "move-item")
						}
						onContextMenu={(event) =>
							onContextMenu?.(event, item.id)
						}
						onPointerEnter={() => onHoverEnter(item.id)}
						onPointerLeave={() => onHoverLeave(item.id)}
					>
						<rect
							x={abs.x}
							y={abs.y}
							width={abs.w}
							height={abs.h}
							fill={
								isSelected || hovered ? C_ITEM : "transparent"
							}
							fillOpacity={isSelected ? 0.08 : hovered ? 0.06 : 0}
							pointerEvents="all"
						/>
						{isSelected ? (
							<Outline r={abs} color={C_ITEM} width={2} />
						) : (
							<Outline
								r={abs}
								color={hovered ? C_ITEM : C_ITEM_IDLE}
								width={1.25}
								dash="4 3"
								haloWidth={3.5}
							/>
						)}
						{showLabel ? (
							<text
								x={abs.x + px(4)}
								y={abs.y + px(14)}
								fontSize={`${px(11)}px`}
								fill="#475569"
								pointerEvents="none"
							>
								{itemLabel(item, fieldLabels)}
							</text>
						) : null}
						<title>{itemLabel(item, fieldLabels)}</title>
					</g>
				);
			})}
		</g>
	);
});

export const BadgeChrome = memo(function BadgeChrome({
	items,
	selectedIds,
	freeArea,
	badgeW,
	badgeH,
	pxPerMm,
	guides,
	marquee,
	fieldLabels,
	onBegin,
}: {
	items: readonly BadgeItem[];
	selectedIds: readonly string[];
	freeArea: BadgeFreeArea;
	badgeW: number;
	badgeH: number;
	pxPerMm: number;
	guides: readonly Guide[];
	marquee: MmRect | null;
	fieldLabels: Map<string, string>;
	onBegin: BadgeBeginHandler;
}) {
	const px = (n: number) => n / pxPerMm;
	const hs = px(HANDLE_PX);
	const hit = px(HANDLE_HIT_PX);
	const enabledItems = items.filter((item) => item.enabled);
	const selectedItem =
		enabledItems.find(
			(item) => selectedIds.length === 1 && item.id === selectedIds[0],
		) ?? null;
	const selectedAbs = selectedItem
		? badgeItemAbs(selectedItem, freeArea)
		: null;
	const selectedGroupAbs =
		selectedIds.length > 1
			? unionRects(
					enabledItems
						.filter((item) => selectedIds.includes(item.id))
						.map((item) => badgeItemAbs(item, freeArea)),
				)
			: null;

	const renderHandles = (
		rect: MmRect,
		keys: readonly ResizeHandle[],
		color: string,
		mode: "resize-item" | "resize-free",
		id: string | null,
	) =>
		RESIZE_HANDLES.filter((handle) => keys.includes(handle.key)).map(
			(handle) => {
				const cx = rect.x + rect.w * handle.fx;
				const cy = rect.y + rect.h * handle.fy;
				return (
					<g
						key={`${mode}-${handle.key}`}
						style={{ cursor: handle.cursor }}
						onPointerDown={(event) =>
							onBegin(event, id, mode, handle.key)
						}
					>
						<rect
							x={cx - hit / 2}
							y={cy - hit / 2}
							width={hit}
							height={hit}
							fill="transparent"
						/>
						<rect
							x={cx - hs / 2}
							y={cy - hs / 2}
							width={hs}
							height={hs}
							rx={px(2)}
							fill="#fff"
							stroke={color}
							strokeWidth={2}
							vectorEffect="non-scaling-stroke"
							pointerEvents="none"
						/>
					</g>
				);
			},
		);

	const tabFont = px(11);
	const tabH = px(20);
	const tabText = "Área livre";
	const tabW = tabText.length * tabFont * 0.58 + px(14);
	const tabY = Math.max(freeArea.y - tabH, -BADGE_PAD_MM);

	const chip = selectedItem
		? (() => {
				const text = itemLabel(selectedItem, fieldLabels);
				const w = text.length * tabFont * 0.58 + px(12);
				return {
					text,
					w,
					x: selectedAbs!.x,
					y: Math.max(selectedAbs!.y - tabH - px(2), -BADGE_PAD_MM),
				};
			})()
		: null;

	return (
		<>
			<g pointerEvents="none">
				{guides.map((guide, index) =>
					guide.axis === "v" ? (
						<line
							key={index}
							x1={guide.position}
							y1={-BADGE_PAD_MM}
							x2={guide.position}
							y2={badgeH + BADGE_PAD_MM}
							stroke={C_GUIDE}
							strokeWidth={1.25}
							vectorEffect="non-scaling-stroke"
						/>
					) : (
						<line
							key={index}
							x1={-BADGE_PAD_MM}
							y1={guide.position}
							x2={badgeW + BADGE_PAD_MM}
							y2={guide.position}
							stroke={C_GUIDE}
							strokeWidth={1.25}
							vectorEffect="non-scaling-stroke"
						/>
					),
				)}
			</g>

			<g
				style={{ cursor: "move" }}
				onPointerDown={(event) => onBegin(event, null, "move-free")}
			>
				<rect
					x={freeArea.x}
					y={tabY}
					width={tabW}
					height={tabH}
					rx={px(4)}
					fill={C_FREE}
				/>
				<text
					x={freeArea.x + px(7)}
					y={tabY + tabH / 2}
					fontSize={`${tabFont}px`}
					fontWeight={600}
					fill="#fff"
					dominantBaseline="central"
					pointerEvents="none"
				>
					{tabText}
				</text>
			</g>

			{renderHandles(
				{ x: freeArea.x, y: freeArea.y, w: freeArea.w, h: freeArea.h },
				RESIZE_HANDLES.map((handle) => handle.key),
				C_FREE,
				"resize-free",
				null,
			)}

			{selectedItem && selectedAbs && chip ? (
				<>
					<g pointerEvents="none">
						<rect
							x={chip.x}
							y={chip.y}
							width={chip.w}
							height={tabH}
							rx={px(4)}
							fill={C_ITEM}
						/>
						<text
							x={chip.x + px(6)}
							y={chip.y + tabH / 2}
							fontSize={`${tabFont}px`}
							fontWeight={600}
							fill="#fff"
							dominantBaseline="central"
						>
							{chip.text}
						</text>
					</g>
					{renderHandles(
						selectedAbs,
						selectedItem.kind === "qr"
							? RESIZE_CORNER_KEYS
							: RESIZE_HANDLES.map((handle) => handle.key),
						C_ITEM,
						"resize-item",
						selectedItem.id,
					)}
				</>
			) : null}

			{selectedGroupAbs ? (
				<g>
					<Outline
						r={selectedGroupAbs}
						color={C_ITEM}
						width={2}
						dash="6 4"
					/>
					{renderHandles(
						selectedGroupAbs,
						RESIZE_HANDLES.map((handle) => handle.key),
						C_ITEM,
						"resize-item",
						selectedIds[0] ?? null,
					)}
				</g>
			) : null}

			{marquee ? (
				<rect
					x={marquee.x}
					y={marquee.y}
					width={marquee.w}
					height={marquee.h}
					fill={C_ITEM}
					fillOpacity={0.08}
					stroke={C_ITEM}
					strokeWidth={1.25}
					strokeDasharray="6 4"
					vectorEffect="non-scaling-stroke"
					pointerEvents="none"
				/>
			) : null}
		</>
	);
});
