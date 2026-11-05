"use client";

import { useRef, useState } from "react";

import {
	moveRelRect,
	resizeRelRect,
	snapToGrid,
	type ResizeHandle,
} from "@/components/template-editor/geometry";

import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

const HANDLES: { key: ResizeHandle; fx: number; fy: number; cursor: string }[] =
	[
		{ key: "nw", fx: 0, fy: 0, cursor: "nwse-resize" },
		{ key: "n", fx: 0.5, fy: 0, cursor: "ns-resize" },
		{ key: "ne", fx: 1, fy: 0, cursor: "nesw-resize" },
		{ key: "e", fx: 1, fy: 0.5, cursor: "ew-resize" },
		{ key: "se", fx: 1, fy: 1, cursor: "nwse-resize" },
		{ key: "s", fx: 0.5, fy: 1, cursor: "ns-resize" },
		{ key: "sw", fx: 0, fy: 1, cursor: "nesw-resize" },
		{ key: "w", fx: 0, fy: 0.5, cursor: "ew-resize" },
	];

const PAD = 0.03;

interface DragState {
	id: string;
	mode: "move" | "resize";
	handle: ResizeHandle | null;
	startX: number;
	startY: number;
	origin: { x: number; y: number; w: number; h: number };
	pushed: boolean;
}

function previewText(element: CertificateTemplateElement): string {
	const raw =
		element.type === "verification"
			? (element.message ?? "")
			: element.type === "dynamic_field"
				? `{{${element.field ?? "participant_name"}}}`
				: element.type === "image"
					? element.signatureId
						? "Assinatura"
						: "Imagem"
					: element.content;
	return raw
		.replace(/\{\{\s*participant_name\s*\}\}/gi, "Nome do Participante")
		.replace(/\{\{\s*event_name\s*\}\}/gi, "Semana de Computação")
		.replace(/\{\{\s*workload\s*\}\}/gi, "40 horas")
		.replace(/\{\{\s*code\s*\}\}/gi, "ABCD-EFGH-JKLM")
		.replace(/\{\{\s*verification_url\s*\}\}/gi, "verific.app.br/validar")
		.replace(/\{\{\s*activity_title\s*\}\}/gi, "Mesa Redonda")
		.replace(/\{\{\s*role\s*\}\}/gi, "palestrante")
		.replace(/\*\*/g, "");
}

export function CertificateCanvas({
	layout,
	selectedId,
	onSelect,
	onPatch,
	showGrid = true,
	gridStep = 0.02,
}: {
	layout: CertificateTemplateLayout;
	selectedId: string | null;
	onSelect: (id: string | null) => void;
	onPatch: (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory?: boolean,
	) => void;
	showGrid?: boolean;
	gridStep?: number;
}) {
	const svgRef = useRef<SVGSVGElement | null>(null);
	const dragRef = useRef<DragState | null>(null);
	const [hoverId, setHoverId] = useState<string | null>(null);

	const toRel = (clientX: number, clientY: number) => {
		const el = svgRef.current;
		if (!el) return { x: 0, y: 0 };
		const rect = el.getBoundingClientRect();
		// viewBox inclui PAD ao redor: converte para 0..1 + pad.
		const vx = ((clientX - rect.left) / rect.width) * (1 + PAD * 2) - PAD;
		const vy =
			((clientY - rect.top) / rect.height) * ((210 / 297) + PAD * 2) - PAD;
		return { x: vx, y: vy };
	};

	const begin = (
		event: React.PointerEvent,
		id: string,
		mode: "move" | "resize",
		handle: ResizeHandle | null = null,
	) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		svgRef.current?.setPointerCapture(event.pointerId);
		const element = layout.elements.find((item) => item.id === id);
		if (!element) return;
		const point = toRel(event.clientX, event.clientY);
		dragRef.current = {
			id,
			mode,
			handle,
			startX: point.x,
			startY: point.y,
			origin: { x: element.x, y: element.y, w: element.w, h: element.h },
			pushed: false,
		};
		onSelect(id);
	};

	const move = (event: React.PointerEvent) => {
		const drag = dragRef.current;
		if (!drag) return;
		const point = toRel(event.clientX, event.clientY);
		const dx = point.x - drag.startX;
		const dy = point.y - drag.startY;
		if (Math.abs(dx) < 0.002 && Math.abs(dy) < 0.002 && !drag.pushed)
			return;

		const pushHistory = !drag.pushed;
		drag.pushed = true;
		const apply = (fn: (draft: CertificateTemplateLayout) => void) => {
			onPatch(fn, pushHistory);
		};

		if (drag.mode === "move") {
			const snapped = {
				x: snapToGrid(drag.origin.x + dx, gridStep, 0.005),
				y: snapToGrid(drag.origin.y + dy, gridStep, 0.005),
			};
			const next = moveRelRect(
				{ ...drag.origin },
				snapped.x - drag.origin.x,
				snapped.y - drag.origin.y,
			);
			apply((draft) => {
				const target = draft.elements.find(
					(item) => item.id === drag.id,
				);
				if (!target) return;
				target.x = next.x;
				target.y = next.y;
			});
			return;
		}

		if (!drag.handle) return;
		const next = resizeRelRect(drag.origin, drag.handle, dx, dy, 0.02);
		apply((draft) => {
			const target = draft.elements.find((item) => item.id === drag.id);
			if (!target) return;
			target.x = next.x;
			target.y = next.y;
			target.w = next.w;
			target.h = next.h;
		});
	};

	const end = (event: React.PointerEvent) => {
		if (svgRef.current?.hasPointerCapture(event.pointerId)) {
			svgRef.current.releasePointerCapture(event.pointerId);
		}
		dragRef.current = null;
	};

	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.key === "Escape") {
			onSelect(null);
			return;
		}
		if (!selectedId) return;
		const step = event.shiftKey ? 0.02 : 0.005;
		let dx = 0;
		let dy = 0;
		if (event.key === "ArrowLeft") dx = -step;
		else if (event.key === "ArrowRight") dx = step;
		else if (event.key === "ArrowUp") dy = -step;
		else if (event.key === "ArrowDown") dy = step;
		else return;
		event.preventDefault();
		const id = selectedId;
		onPatch(
			(draft) => {
				const target = draft.elements.find((item) => item.id === id);
				if (!target) return;
				const next = moveRelRect(
					{ x: target.x, y: target.y, w: target.w, h: target.h },
				dx,
				dy,
			);
			target.x = next.x;
			target.y = next.y;
		},
		true,
	);
	};

	const aspect = 297 / 210;
	const gridLines: React.ReactNode[] = [];
	if (showGrid && gridStep > 0) {
		for (let x = gridStep; x < 1; x += gridStep) {
			gridLines.push(
				<line
					key={`v${x.toFixed(3)}`}
					x1={x}
					y1={0}
					x2={x}
					y2={1 / aspect}
					stroke="#64748b"
					strokeOpacity={0.18}
					strokeWidth={0.0015}
				/>,
			);
		}
		const h = 1 / aspect;
		for (let y = gridStep / aspect; y < h; y += gridStep / aspect) {
			gridLines.push(
				<line
					key={`h${y.toFixed(3)}`}
					x1={0}
					y1={y}
					x2={1}
					y2={y}
					stroke="#64748b"
					strokeOpacity={0.18}
					strokeWidth={0.0015}
				/>,
			);
		}
	}

	return (
		<svg
			ref={svgRef}
			viewBox={`${-PAD} ${-PAD} ${1 + PAD * 2} ${1 / aspect + PAD * 2}`}
			className="h-auto w-full touch-none rounded-md outline-none select-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
			style={{ background: "#e2e8f0", aspectRatio: "297 / 210" }}
			onPointerMove={move}
			onPointerUp={end}
			onPointerCancel={end}
			onPointerDown={() => onSelect(null)}
			onKeyDown={onKeyDown}
			// oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- svg tem role=application e trata setas do teclado; foco é funcional
			tabIndex={0}
			role="application"
			aria-label="Editor do certificado (setas movem o elemento selecionado)"
		>
			<rect x={0} y={0} width={1} height={1 / aspect} fill="#fff" />
			{layout.artworkUrl ? (
				<image
					href={layout.artworkUrl}
					x={0}
					y={0}
					width={1}
					height={1 / aspect}
					preserveAspectRatio="xMidYMid slice"
				/>
			) : (
				<text
					x={0.5}
					y={0.5 / aspect}
					textAnchor="middle"
					fontSize={0.025}
					fill="#64748b"
				>
					Envie a arte de fundo para começar
				</text>
			)}
			<g>{gridLines}</g>

			{layout.elements.map((element) => {
				const selected = element.id === selectedId;
				const hovered = element.id === hoverId && !selected;
				const fontSize = element.fontSizePt / 842;
				return (
					<g
						key={element.id}
						style={{ cursor: "move" }}
						onPointerDown={(event) =>
							begin(event, element.id, "move")
						}
						onPointerEnter={() => setHoverId(element.id)}
						onPointerLeave={() =>
							setHoverId((current) =>
								current === element.id ? null : current,
							)
						}
					>
						<rect
							x={element.x}
							y={element.y}
							width={element.w}
							height={element.h}
							fill={
								selected
									? "#2563eb"
									: hovered
										? "#2563eb"
										: "transparent"
							}
							fillOpacity={selected ? 0.08 : hovered ? 0.06 : 0}
						/>
						<rect
							x={element.x}
							y={element.y}
							width={element.w}
							height={element.h}
							fill="none"
							stroke={selected ? "#2563eb" : "#475569"}
							strokeOpacity={selected ? 1 : 0.5}
							strokeWidth={selected ? 0.003 : 0.0015}
							strokeDasharray={selected ? undefined : "0.008 0.006"}
						/>
						{element.type === "image" ? (
							element.imageUrl ? (
								<image
									href={element.imageUrl}
									x={element.x}
									y={element.y}
									width={element.w}
									height={element.h}
									preserveAspectRatio="xMidYMid meet"
								/>
							) : (
								<text
									x={element.x + element.w / 2}
									y={element.y + element.h / 2}
									textAnchor="middle"
									fontSize={0.018}
									fill="#475569"
								>
									Imagem
								</text>
							)
						) : element.type === "verification" ? (
							<g pointerEvents="none">
								<text
									x={
										element.align === "center"
											? element.x + element.w / 2
											: element.align === "right"
												? element.x + element.w
												: element.x
									}
									y={element.y + fontSize}
									textAnchor={
										element.align === "center"
											? "middle"
											: element.align === "right"
												? "end"
												: "start"
									}
									fontSize={fontSize}
									fill={element.color}
								>
									{previewText(element).slice(0, 80)}
								</text>
								{(element.showQr ?? true) ? (
									<rect
										x={
											element.x +
											element.w -
											(element.qrSizeMm ?? 15) / 297
										}
										y={element.y + element.h - 0.06}
										width={(element.qrSizeMm ?? 15) / 297}
										height={(element.qrSizeMm ?? 15) / 297}
										fill="#fff"
										stroke="#0f172a"
										strokeWidth={0.001}
									/>
								) : null}
								{(element.showCode ?? true) ? (
									<text
										x={element.x}
										y={element.y + element.h - 0.005}
										fontSize={0.012}
										fontFamily="monospace"
										fill={element.color}
									>
										ABCD-EFGH-JKLM
									</text>
								) : null}
							</g>
						) : (
							<text
								x={
									element.align === "center"
										? element.x + element.w / 2
										: element.align === "right"
											? element.x + element.w
											: element.x
								}
								y={element.y + fontSize}
								textAnchor={
									element.align === "center"
										? "middle"
										: element.align === "right"
											? "end"
											: "start"
								}
								fontSize={fontSize}
								fontWeight={element.weight}
								fill={element.color}
								pointerEvents="none"
							>
								{previewText(element).slice(0, 120)}
							</text>
						)}
						{selected
							? HANDLES.map((handle) => {
									const cx =
										element.x + element.w * handle.fx;
									const cy =
										element.y + element.h * handle.fy;
									return (
										<g
											key={handle.key}
											style={{ cursor: handle.cursor }}
											onPointerDown={(event) =>
												begin(
													event,
													element.id,
													"resize",
													handle.key,
												)
											}
										>
											<rect
												x={cx - 0.012}
												y={cy - 0.012}
												width={0.024}
												height={0.024}
												fill="transparent"
											/>
											<rect
												x={cx - 0.006}
												y={cy - 0.006}
												width={0.012}
												height={0.012}
												fill="#fff"
												stroke="#2563eb"
												strokeWidth={0.002}
											/>
										</g>
									);
								})
							: null}
					</g>
				);
			})}
		</svg>
	);
}
