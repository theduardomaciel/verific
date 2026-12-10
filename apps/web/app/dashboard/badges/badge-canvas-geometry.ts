import {
	relativeToBadge,
	type BadgeItem,
	type BadgeLayout,
} from "@verific/document-editor";

import type { MmRect } from "./badge-canvas-types";

export type BadgeFreeArea = BadgeLayout["freeArea"];

export function itemLabel(
	item: BadgeItem,
	fieldLabels: Map<string, string>,
): string {
	if (item.kind === "qr") return "QR";
	if (item.kind === "logo") return "Logo";
	if (item.source === "name") return "Nome";
	if (!item.source) return item.label || "Linha";
	return fieldLabels.get(item.source) ?? item.label ?? "Linha";
}

function hasValue(
	item: BadgeItem,
	sample: { name: string; fields: Record<string, string> },
): boolean {
	if (item.kind !== "text") return true;
	if (item.source === "name") return sample.name.trim().length > 0;
	if (!item.source) return false;
	return (sample.fields[item.source] ?? "").trim().length > 0;
}

export function itemNeedsLabel(
	item: BadgeItem,
	sample: { name: string; fields: Record<string, string> },
	hasPrimitives: boolean,
): boolean {
	if (!hasPrimitives) return true;
	if (item.kind === "text" && !hasValue(item, sample)) return true;
	return item.kind === "logo" && !item.imageUrl;
}

/** Rect absoluto do item em mm; QR é sempre renderizado como quadrado. */
export function badgeItemAbs(item: BadgeItem, freeArea: BadgeFreeArea): MmRect {
	const base = relativeToBadge(item.rect, freeArea);
	if (item.kind !== "qr") return base;
	const side = Math.min(base.w, base.h);
	return {
		x: base.x + (base.w - side) / 2,
		y: base.y + (base.h - side) / 2,
		w: side,
		h: side,
	};
}
