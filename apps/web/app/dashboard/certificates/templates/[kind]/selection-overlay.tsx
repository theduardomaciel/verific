"use client";

import type { PointerEvent as ReactPointerEvent } from "react";

import {
	isPageRectClipped,
	RESIZE_CORNER_KEYS,
	RESIZE_HANDLES,
	visibleViewportFrame,
	type ResizeHandle,
	type Viewport,
} from "@verific/document-editor";
import type { CertificateTemplateElement } from "@verific/drizzle/certificate-template";

export function SelectionOverlay({
	element,
	view,
	panning,
	spaceReady,
	onResizeStart,
}: {
	element: CertificateTemplateElement;
	view: Viewport;
	panning: boolean;
	spaceReady: boolean;
	onResizeStart: (
		event: ReactPointerEvent,
		id: string,
		mode: "resize",
		handle: ResizeHandle,
	) => void;
}) {
	const frame = visibleViewportFrame(element, view);
	if (!frame || frame.width <= 0 || frame.height <= 0) return null;
	const clipped = isPageRectClipped(element, view);
	// QR is a physical square: only corners, matching the shared resize constraint.
	const handles =
		element.type === "qr"
			? RESIZE_HANDLES.filter((handle) =>
					RESIZE_CORNER_KEYS.includes(handle.key),
				)
			: RESIZE_HANDLES;

	return (
		<div className="pointer-events-none absolute inset-0 z-20">
			{clipped ? (
				<div
					className="pointer-events-none absolute border-2 border-dashed border-blue-500/70"
					style={{
						left: `${frame.left * 100}%`,
						top: `${frame.top * 100}%`,
						width: `${frame.width * 100}%`,
						height: `${frame.height * 100}%`,
					}}
				/>
			) : null}
			{!element.locked
				? handles.map((handle) => (
						<div
							key={`handle-${handle.key}`}
							className="pointer-events-auto absolute flex size-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
							style={{
								left: `${(frame.left + frame.width * handle.fx) * 100}%`,
								top: `${(frame.top + frame.height * handle.fy) * 100}%`,
								cursor: panning
									? "grabbing"
									: spaceReady
										? "grab"
										: handle.cursor,
							}}
							onPointerDown={(event) =>
								onResizeStart(
									event,
									element.id,
									"resize",
									handle.key,
								)
							}
						>
							<div className="pointer-events-none size-3 rounded-[2px] border-2 border-blue-500 bg-white" />
						</div>
					))
				: null}
		</div>
	);
}
