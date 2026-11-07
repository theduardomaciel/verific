import type { PointerEvent as ReactPointerEvent } from "react";

import type { ResizeHandle } from "@verific/document-editor";

export interface SnapSettings {
	gridOn: boolean;
	gridSizeMm: number;
	snapItems: boolean;
	snapFree: boolean;
	toleranceMm: number;
}

export type BadgeDragMode =
	| "move-item"
	| "resize-item"
	| "move-free"
	| "resize-free";

export interface MmRect {
	x: number;
	y: number;
	w: number;
	h: number;
}

export type BadgeBeginHandler = (
	event: ReactPointerEvent,
	id: string | null,
	mode: BadgeDragMode,
	handle?: ResizeHandle | null,
) => void;
