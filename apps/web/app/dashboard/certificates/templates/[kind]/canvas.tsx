"use client";

import { useRef } from "react";

import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

interface DragState {
	id: string;
	mode: "move" | "resize";
	startX: number;
	startY: number;
	originX: number;
	originY: number;
	originW: number;
	originH: number;
}

function previewText(element: CertificateTemplateElement): string {
	const raw =
		element.type === "verification"
			? (element.message ?? "")
			: element.type === "dynamic_field"
				? `{{${element.field ?? "participant_name"}}}`
				: element.content;
	return raw
		.replace(/\{\{\s*participant_name\s*\}\}/gi, "Nome do Participante")
		.replace(/\{\{\s*event_name\s*\}\}/gi, "Semana de Computação")
		.replace(/\{\{\s*workload\s*\}\}/gi, "40 horas")
		.replace(/\{\{\s*code\s*\}\}/gi, "ABCD-EFGH-JKLM")
		.replace(/\{\{\s*verification_url\s*\}\}/gi, "verific.app.br/validar")
		.replace(/\*\*/g, "");
}

export function CertificateCanvas({
	layout,
	selectedId,
	onSelect,
	onChange,
}: {
	layout: CertificateTemplateLayout;
	selectedId: string | null;
	onSelect: (id: string | null) => void;
	onChange: (layout: CertificateTemplateLayout) => void;
}) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const dragRef = useRef<DragState | null>(null);

	const updateElement = (
		id: string,
		patch: Partial<CertificateTemplateElement>,
	) => {
		onChange({
			...layout,
			elements: layout.elements.map((element) =>
				element.id === id ? { ...element, ...patch } : element,
			),
		});
	};

	const onPointerDown = (
		event: React.PointerEvent,
		element: CertificateTemplateElement,
		mode: "move" | "resize",
	) => {
		event.stopPropagation();
		onSelect(element.id);
		containerRef.current?.setPointerCapture(event.pointerId);
		dragRef.current = {
			id: element.id,
			mode,
			startX: event.clientX,
			startY: event.clientY,
			originX: element.x,
			originY: element.y,
			originW: element.w,
			originH: element.h,
		};
	};

	const onPointerMove = (event: React.PointerEvent) => {
		const drag = dragRef.current;
		const container = containerRef.current;
		if (!drag || !container) return;
		const rect = container.getBoundingClientRect();
		if (rect.width === 0 || rect.height === 0) return;
		const dx = (event.clientX - drag.startX) / rect.width;
		const dy = (event.clientY - drag.startY) / rect.height;
		if (drag.mode === "move") {
			updateElement(drag.id, {
				x: Math.min(1 - 0.02, Math.max(0, drag.originX + dx)),
				y: Math.min(1 - 0.02, Math.max(0, drag.originY + dy)),
			});
			return;
		}
		updateElement(drag.id, {
			w: Math.min(1 - drag.originX, Math.max(0.02, drag.originW + dx)),
			h: Math.min(1 - drag.originY, Math.max(0.02, drag.originH + dy)),
		});
	};

	const onPointerUp = (event: React.PointerEvent) => {
		dragRef.current = null;
		containerRef.current?.releasePointerCapture(event.pointerId);
	};

	return (
		<div
			ref={containerRef}
			className="bg-muted relative w-full touch-none overflow-hidden rounded-md border shadow-sm select-none"
			style={{
				aspectRatio: "297 / 210",
				containerType: "inline-size",
				backgroundImage: layout.artworkUrl
					? `url("${layout.artworkUrl}")`
					: undefined,
				backgroundSize: "cover",
				backgroundPosition: "center",
			}}
			onPointerMove={onPointerMove}
			onPointerUp={onPointerUp}
			onPointerCancel={onPointerUp}
			onPointerDown={() => onSelect(null)}
		>
			{!layout.artworkUrl ? (
				<div className="text-muted-foreground absolute inset-0 flex items-center justify-center text-sm">
					Envie a arte de fundo para começar
				</div>
			) : null}

			{layout.elements.map((element) => {
				const selected = element.id === selectedId;
				const isVerification = element.type === "verification";
				const fontCqw = element.fontSizePt / 8.42;
				return (
					<div
						key={element.id}
						className={
							selected
								? "absolute cursor-move outline-2 outline-blue-500"
								: "absolute cursor-move outline-1 outline-blue-500/20 hover:outline-blue-500/50"
						}
						style={{
							left: `${element.x * 100}%`,
							top: `${element.y * 100}%`,
							width: `${element.w * 100}%`,
							height: `${element.h * 100}%`,
						}}
						onPointerDown={(event) =>
							onPointerDown(event, element, "move")
						}
					>
						{isVerification ? (
							<div
								className="flex h-full w-full flex-col items-end gap-1 text-right"
								style={{
									color: element.color,
									fontSize: `${Math.max(fontCqw, 1.1)}cqw`,
									lineHeight: 1.3,
								}}
							>
								<div className="max-h-[70%] overflow-hidden">
									{previewText(element)}
								</div>
								<div className="flex items-end gap-1">
									{(element.showCode ?? true) ? (
										<span
											className="font-mono"
											style={{ fontSize: "1.1cqw" }}
										>
											ABCD-EFGH-JKLM
										</span>
									) : null}
									{(element.showQr ?? true) ? (
										<div
											className="flex items-center justify-center border border-black/30 bg-white text-[0.8cqw] text-black"
											style={{
												width: `${(element.qrSizeMm ?? 15) / 2.97}cqw`,
												aspectRatio: "1",
											}}
										>
											QR
										</div>
									) : null}
								</div>
							</div>
						) : (
							<div
								className="flex h-full w-full overflow-hidden whitespace-pre-wrap"
								style={{
									color: element.color,
									fontSize: `${fontCqw}cqw`,
									fontWeight: element.weight,
									lineHeight: 1.3,
									textAlign: element.align,
									alignItems:
										element.anchor === "bottom"
											? "flex-end"
											: "flex-start",
									justifyContent:
										element.align === "center"
											? "center"
											: element.align === "right"
												? "flex-end"
												: "flex-start",
								}}
							>
								{previewText(element)}
							</div>
						)}
						{selected ? (
							<div
								className="absolute -right-1.5 -bottom-1.5 h-3 w-3 cursor-nwse-resize rounded-sm border border-white bg-blue-600"
								onPointerDown={(event) =>
									onPointerDown(event, element, "resize")
								}
							/>
						) : null}
					</div>
				);
			})}
		</div>
	);
}
