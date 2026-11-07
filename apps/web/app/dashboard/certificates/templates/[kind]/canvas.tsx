"use client";

import { memo, useEffect, useMemo, useRef, useState } from "react";

import { Maximize2, Minus, Plus } from "lucide-react";

import {
	CERTIFICATE_WIDTH_SAFETY_PT,
	estimateFontSizeForBox,
	layoutCertificateText,
} from "@verific/api/certificates/text-layout";
import {
	clampView,
	encodeQrModules,
	fitView,
	moveRelRect,
	panByPixels,
	rectFromPoints,
	rectsInMarquee,
	resizeRelRect,
	snapRelRects,
	unionRects,
	viewBoxOf,
	viewToPage,
	widthForZoom,
	zoomAt,
	zoomPercent,
	type Guide,
	type RelRect,
	type ResizeHandle,
	type Viewport,
} from "@verific/document-editor";
import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import { Button } from "@/components/ui/button";

import {
	CERT_ASPECT as ASPECT,
	CERT_MM_TO_PT as MM_TO_PT,
	CERT_PAD as PAD,
	CERT_PAGE_HEIGHT_PT as PAGE_HEIGHT_PT,
	CERT_PAGE_WIDTH_PT as PAGE_WIDTH_PT,
	CERT_PAGE_WIDTH_PX,
	elementRawText,
} from "@/lib/certificates/canvas-geometry";
import {
	fontRequirementsForWeights,
	measureRenderedText,
	useCertificateMeasure,
	type CertificateMeasure,
} from "@/lib/certificates/text-measure";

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

const SAMPLE_URL = "https://verific.app.br/validar/ABCDEFGHJKLM";

/**
 * Folga do recorte, em unidades do viewBox. Mantém a tinta dos textos
 * (ascendentes, descendentes e antialiasing) dentro do recorte mesmo
 * quando a métrica da fonte e o desenho divergem por uma fração de ponto.
 */
const CLIP_SAFETY = 0.75 / PAGE_WIDTH_PT;

/**
 * Firefox/Zen quantiza `font-size` de SVG para 1/60 de unidade (1 app
 * unit). Neste viewBox, fontes pequenas eram arredondadas para ~14pt e
 * pintadas fora do tamanho ajustado. Para evitar isso, o texto é pintado
 * em um múltiplo exato de 1/60 e o grupo aplica a escala final.
 */
const SVG_FONT_UNITS_PER_USER = 60;

/** Limites de zoom em relação ao tamanho físico da página. */
const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;

/** Distâncias de encaixe/arraste medidas em pixels de tela. */
const SNAP_PX = 6;
const GRID_SNAP_PX = 4;
const DRAG_THRESHOLD_PX = 2;
const MARQUEE_THRESHOLD_PX = 4;

/** Larguras visíveis mínima/máxima para o viewport atual. */
function viewLimits(viewportWidth: number) {
	const minW =
		viewportWidth > 0
			? viewportWidth / (CERT_PAGE_WIDTH_PX * MAX_ZOOM)
			: 0.1;
	const maxW =
		viewportWidth > 0 ? viewportWidth / (CERT_PAGE_WIDTH_PX * MIN_ZOOM) : 4;
	return { minW, maxW };
}

function svgFontBase(fontSize: number): {
	base: number;
	scale: number;
} {
	const units = Math.max(1, Math.round(fontSize * SVG_FONT_UNITS_PER_USER));
	const base = units / SVG_FONT_UNITS_PER_USER;
	return { base, scale: fontSize / base };
}

function ScaledSvgText({
	x,
	y,
	fontSize,
	children,
	...props
}: React.SVGProps<SVGTextElement> & {
	x: number;
	y: number;
	fontSize: number;
}) {
	const { base, scale } = svgFontBase(fontSize);
	const scaled = Math.abs(scale - 1) > 1e-4;
	return (
		<g
			transform={
				scaled ? `translate(${x} ${y}) scale(${scale})` : undefined
			}
		>
			<text
				x={scaled ? 0 : x}
				y={scaled ? 0 : y}
				fontSize={`${base.toFixed(8)}px`}
				{...props}
			>
				{children}
			</text>
		</g>
	);
}

interface DragState {
	ids: string[];
	mode: "move" | "resize";
	handle: ResizeHandle | null;
	pointerId: number;
	startX: number;
	startY: number;
	group: RelRect;
	origins: Map<string, RelRect>;
	/** Fonte original p/ o modo "escalar com a caixa". */
	baseFontSizePt?: number;
	scaleFont?: boolean;
	pushed: boolean;
}

interface MarqueeState {
	startX: number;
	startY: number;
	currentX: number;
	currentY: number;
	additive: boolean;
	moved: boolean;
}

interface PanState {
	pointerId: number;
	startX: number;
	startY: number;
	view: Viewport;
}

const SAMPLE_VALUES: Record<string, string> = {
	participant_name: "Conceição de Almeida Souza e Silva Pereira",
	holder_name: "Conceição de Almeida Souza e Silva Pereira",
	event_name: "Semana de Computação",
	institution: "Instituto de Computação da UFAL",
	edition: "8ª",
	acronym: "Secomp",
	modality: "presencial",
	workload: "40 horas e 30 minutos",
	code: "ABCD-EFGH-JKLM",
	verification_url: "https://verific.app.br/validar/ABCDEFGHJKLM",
	issue_date: "01 de novembro de 2026",
	date_range: "dos dias 26 a 30 de outubro de 2026",
	activity_title: "Mesa Redonda “A Cena”",
	activity_type: "Mesa Redonda",
	activity_date: "no dia 26 de outubro de 2026",
	role: "integrante",
	role_label: "integrante",
	activities: "Mesa Redonda, Minicurso de Introdução ao Rust",
	do_da: "da",
	no_na: "na",
	realizado: "realizada",
};

function sampleFor(key: string): string {
	const normalized = key.trim().toLowerCase();
	if (normalized.startsWith("form:")) return "Ciência da Computação";
	return SAMPLE_VALUES[normalized] ?? "Exemplo";
}

/** Mesmo resolvedor do PDF, mas com dados de amostra e `**` preservado. */
export function resolvePreviewText(raw: string): string {
	return raw
		.split("\n")
		.map((line) =>
			line
				.replace(/[\t\f\v ]+/g, " ")
				.replace(
					/\{\{\s*([a-z0-9_:]+)\s*\}\}/gi,
					(_match, key: string) => sampleFor(key),
				)
				.trim(),
		)
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function toViewY(fraction: number): number {
	return fraction / ASPECT;
}

function toViewHeight(fraction: number): number {
	return fraction / ASPECT;
}

/** Bloco de texto renderizado com as MESMAS linhas/tamanho do PDF. */
function TextBlock({
	element,
	text,
	measure,
	box,
	maxWidthPt,
	maxHeightPt,
	anchor,
	pxUnit,
}: {
	element: CertificateTemplateElement;
	text: string;
	measure: CertificateMeasure;
	/** Caixa em unidades do viewBox (largura = 1). */
	box: { x: number; y: number; w: number; h: number };
	maxWidthPt: number;
	maxHeightPt: number;
	anchor: "top" | "bottom";
	/** Unidade do viewBox por pixel de tela (mantém o ponto constante). */
	pxUnit: number;
}) {
	const weight = element.weight;
	const boldWeight = Math.max(700, Math.min(900, weight + 300));
	const family = element.family.trim() || "Poppins";
	const fontMetricsRaw = measure.metrics(family, weight);
	const boldMetrics = measure.metrics(family, boldWeight);
	// Runs em negrito podem ter tinta mais alta/baixa; usa o envelope das
	// duas variantes para que nenhuma linha seja cortada.
	const fontMetrics = {
		ascent: Math.max(fontMetricsRaw.ascent, boldMetrics.ascent),
		descent: Math.max(fontMetricsRaw.descent, boldMetrics.descent),
	};
	const scaleMode = element.boxMode === "scale";
	const layoutSize = scaleMode
		? element.fontSizePt
		: Math.max(element.minFontSizePt, element.fontSizePt);
	const layoutMinSize = scaleMode
		? element.fontSizePt
		: element.minFontSizePt;
	const layoutMaxLines = scaleMode ? null : element.maxLines;
	const layoutOverflow = scaleMode ? "ellipsis" : element.overflow;
	const layoutAt = (availableWidthPt: number) =>
		layoutCertificateText({
			text,
			size: layoutSize,
			minSize: layoutMinSize,
			maxWidth: availableWidthPt,
			maxHeight: maxHeightPt,
			maxLines: layoutMaxLines,
			lineHeight: element.lineHeight,
			ascent: fontMetrics.ascent,
			descent: fontMetrics.descent,
			overflow: layoutOverflow,
			measure: (value, bold, size) =>
				measure(value, family, bold ? boldWeight : weight, size),
		});
	let fitted = layoutAt(maxWidthPt);
	// O canvas 2D pode resolver uma fonte diferente da que o SVG pinta
	// (fonte local x embutida, fallback etc.). Confere a linha mais larga
	// contra o motor do SVG e, se o desenho passar da caixa, refaz o
	// layout com a largura equivalente — assim a fonte reduz ou entra a
	// reticência antes de o recorte cortar o texto.
	const fitLimit = Math.max(0, maxWidthPt - CERTIFICATE_WIDTH_SAFETY_PT);
	if (fitLimit > 0) {
		let available = maxWidthPt;
		for (let pass = 0; pass < 3; pass++) {
			let widestPainted = 0;
			for (const line of fitted.lines) {
				const painted = line.runs.reduce(
					(total, run) =>
						total +
						measureRenderedText(
							run.text,
							family,
							run.bold ? boldWeight : weight,
							fitted.size,
						),
					0,
				);
				if (painted > widestPainted) widestPainted = painted;
			}
			if (widestPainted <= fitLimit + 0.5) break;
			available = Math.max(1, available * (fitLimit / widestPainted));
			fitted = layoutAt(available);
		}
	}
	const fontSize = fitted.size / PAGE_WIDTH_PT;
	const lineHeight = (fitted.size * fitted.lineHeight) / PAGE_WIDTH_PT;
	const ascent = (fontMetrics.ascent * fitted.size) / PAGE_WIDTH_PT;
	const descent = (fontMetrics.descent * fitted.size) / PAGE_WIDTH_PT;
	const firstBaseline =
		anchor === "bottom"
			? box.y +
				box.h -
				descent -
				Math.max(0, fitted.lines.length - 1) * lineHeight
			: box.y + ascent;

	return (
		<>
			{fitted.lines.map((line, lineIndex) => {
				const lineWidth = line.width / PAGE_WIDTH_PT;
				const x0 =
					box.x +
					(element.align === "center"
						? Math.max(0, (box.w - lineWidth) / 2)
						: element.align === "right"
							? Math.max(0, box.w - lineWidth)
							: 0);
				const y = firstBaseline + lineIndex * lineHeight;
				const { base: baseFontSize, scale: textScale } =
					svgFontBase(fontSize);
				const scaled = Math.abs(textScale - 1) > 1e-4;
				return (
					<g
						key={lineIndex}
						transform={
							scaled
								? `translate(${x0} ${y}) scale(${textScale})`
								: undefined
						}
					>
						<text
							x={scaled ? 0 : x0}
							y={scaled ? 0 : y}
							fontFamily={family}
							fontSize={`${baseFontSize.toFixed(8)}px`}
							fill={element.color}
							xmlSpace="preserve"
						>
							{line.runs.map((run, runIndex) => {
								const decoration = [
									run.underline ? "underline" : "",
									run.strike ? "line-through" : "",
								]
									.filter(Boolean)
									.join(" ");
								return (
									<tspan
										key={runIndex}
										fontWeight={
											run.bold ? boldWeight : weight
										}
										fontStyle={
											run.italic ? "italic" : undefined
										}
										textDecoration={decoration || undefined}
									>
										{run.text}
									</tspan>
								);
							})}
						</text>
					</g>
				);
			})}
			{fitted.truncated ? (
				<circle
					cx={box.x + box.w - 8 * pxUnit}
					cy={box.y + 8 * pxUnit}
					r={6 * pxUnit}
					fill="#dc2626"
					stroke="#ffffff"
					strokeWidth={1.5 * pxUnit}
					pointerEvents="none"
				>
					<title>Texto truncado neste bloco</title>
				</circle>
			) : null}
		</>
	);
}

const QrPattern = memo(function QrPattern({
	x,
	y,
	size,
	payload,
}: {
	x: number;
	y: number;
	size: number;
	payload: string;
}) {
	const modules = useMemo(() => encodeQrModules(payload), [payload]);
	const total = modules.length + 8;
	const cell = size / total;
	return (
		<>
			<rect x={x} y={y} width={size} height={size} fill="#ffffff" />
			{modules.map((row, rowIndex) =>
				row.map((dark, colIndex) =>
					dark ? (
						<rect
							key={`${rowIndex}-${colIndex}`}
							x={x + (colIndex + 4) * cell}
							y={y + (rowIndex + 4) * cell}
							width={cell}
							height={cell}
							fill="#000000"
						/>
					) : null,
				),
			)}
		</>
	);
});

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
	view,
	onViewChange,
}: {
	layout: CertificateTemplateLayout;
	selectedIds: string[];
	onSelect: (id: string | null, additive?: boolean) => void;
	onSelectMany?: (ids: string[]) => void;
	onPatch: (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory?: boolean,
	) => void;
	onContextMenu?: (event: React.MouseEvent, elementId: string | null) => void;
	onEditText?: (elementId: string) => void;
	editingId?: string | null;
	showGrid?: boolean;
	gridStep?: number;
	/** Estado do viewport (pan/zoom) controlado pelo pai. */
	view: Viewport;
	onViewChange: (view: Viewport) => void;
}) {
	const svgRef = useRef<SVGSVGElement | null>(null);
	const viewportRef = useRef<HTMLDivElement | null>(null);
	const dragRef = useRef<DragState | null>(null);
	const marqueeRef = useRef<MarqueeState | null>(null);
	const panRef = useRef<PanState | null>(null);
	const [hoverId, setHoverId] = useState<string | null>(null);
	const [guides, setGuides] = useState<Guide[]>([]);
	const [marquee, setMarquee] = useState<RelRect | null>(null);
	const [viewportSize, setViewportSize] = useState({ w: 0, h: 0 });
	const [viewMode, setViewMode] = useState<"fit" | "custom">("fit");
	const [spaceReady, setSpaceReady] = useState(false);
	const [panning, setPanning] = useState(false);

	const viewRef = useRef(view);
	const onViewChangeRef = useRef(onViewChange);
	const viewportSizeRef = useRef(viewportSize);
	const viewModeRef = useRef(viewMode);
	const spaceReadyRef = useRef(false);
	const hoveringRef = useRef(false);

	/** Atualiza o viewport e mantém a ref em sincronia imediata. */
	const commitView = (next: Viewport) => {
		viewRef.current = next;
		onViewChangeRef.current(next);
	};

	useEffect(() => {
		viewRef.current = view;
		onViewChangeRef.current = onViewChange;
		viewportSizeRef.current = viewportSize;
		viewModeRef.current = viewMode;
	});

	// Mede o viewport e mantém o "ajustar à tela" sincronizado. Fora do
	// modo fit, só reaplica o clamp para a página não sumir ao redimensionar.
	useEffect(() => {
		const el = viewportRef.current;
		if (!el) return;
		const update = () => {
			const rect = el.getBoundingClientRect();
			if (rect.width <= 0 || rect.height <= 0) return;
			const nextSize = { w: rect.width, h: rect.height };
			viewportSizeRef.current = nextSize;
			setViewportSize(nextSize);
			if (viewModeRef.current === "fit") {
				commitView(fitView(PAD));
			} else {
				commitView(clampView(viewRef.current, viewLimits(rect.width)));
			}
		};
		update();
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => observer.disconnect();
	}, []);

	// Wheel precisa de listener nativo não-passivo para poder chamar
	// preventDefault sem cair no aviso de listener passivo do React.
	useEffect(() => {
		const el = viewportRef.current;
		if (!el) return;
		const onWheel = (event: WheelEvent) => {
			const target = event.target as HTMLElement | null;
			if (target?.closest("[data-canvas-ui]")) return;
			if (dragRef.current || marqueeRef.current) return;
			const width = viewportSizeRef.current.w;
			if (width <= 0) return;
			const rect = el.getBoundingClientRect();
			const fx = (event.clientX - rect.left) / rect.width;
			const fy = (event.clientY - rect.top) / rect.height;
			const scale =
				event.deltaMode === 1
					? 16
					: event.deltaMode === 2
						? rect.height
						: 1;
			const rawDeltaY = event.deltaY * scale;

			if (event.ctrlKey || event.metaKey) {
				event.preventDefault();
				const factor = Math.exp(-rawDeltaY * 0.0025);
				const limits = viewLimits(width);
				viewModeRef.current = "custom";
				setViewMode("custom");
				commitView(
					zoomAt(
						viewRef.current,
						factor,
						fx,
						fy,
						limits.minW,
						limits.maxW,
					),
				);
				return;
			}

			const current = viewRef.current;
			if (current.w >= 1 + PAD * 2 - 1e-6) {
				// A página inteira já está visível: deixa o scroll da
				// página funcionar normalmente.
				return;
			}
			event.preventDefault();
			const deltaX =
				event.shiftKey && event.deltaX === 0
					? event.deltaY * scale
					: event.deltaX * scale;
			const deltaY =
				event.shiftKey && event.deltaX === 0 ? 0 : event.deltaY * scale;
			const perPx = current.w / width;
			commitView(
				clampView(
					{
						...current,
						x: current.x + deltaX * perPx,
						y: current.y + deltaY * perPx,
					},
					viewLimits(width),
				),
			);
		};
		el.addEventListener("wheel", onWheel, { passive: false });
		return () => el.removeEventListener("wheel", onWheel);
	}, []);

	// Segurar espaço arma o pan, mas nunca enquanto o foco está em um
	// campo editável ou botão.
	useEffect(() => {
		const isTypingTarget = (target: EventTarget | null) => {
			const el = target as HTMLElement | null;
			return Boolean(
				el?.closest(
					"input, textarea, select, button, [contenteditable='true'], [role='textbox']",
				),
			);
		};
		const down = (event: KeyboardEvent) => {
			if (event.code !== "Space" || event.repeat) return;
			if (!hoveringRef.current || isTypingTarget(event.target)) return;
			event.preventDefault();
			spaceReadyRef.current = true;
			setSpaceReady(true);
		};
		const up = (event: KeyboardEvent) => {
			if (event.code !== "Space") return;
			spaceReadyRef.current = false;
			setSpaceReady(false);
		};
		const blur = () => {
			spaceReadyRef.current = false;
			setSpaceReady(false);
		};
		window.addEventListener("keydown", down);
		window.addEventListener("keyup", up);
		window.addEventListener("blur", blur);
		return () => {
			window.removeEventListener("keydown", down);
			window.removeEventListener("keyup", up);
			window.removeEventListener("blur", blur);
		};
	}, []);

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
					})),
			),
		[layout.elements],
	);
	const { measure, error: measureError } =
		useCertificateMeasure(requirements);

	// Ao entrar no modo "escalar com a caixa", a altura da caixa passa a
	// mandar no tamanho da fonte. Sincroniza na troca de modo (e na carga
	// inicial de layouts já nesse modo). Mudanças diretas de tamanho no
	// painel redimensionam a caixa para o bloco de texto; resizes pelo
	// canvas já atualizam os dois e são ignorados aqui.
	const boxModeRef = useRef<Map<string, string>>(new Map());
	const fontSizeRef = useRef<Map<string, number>>(new Map());
	const skipBoxResizeRef = useRef<Set<string>>(new Set());
	useEffect(() => {
		if (!measure) return;
		const updates: {
			id: string;
			size?: number;
			h?: number;
			y?: number;
		}[] = [];
		for (const element of layout.elements) {
			const previousMode = boxModeRef.current.get(element.id);
			const previousSize = fontSizeRef.current.get(element.id);
			const textLike =
				element.type === "text" ||
				element.type === "dynamic_field" ||
				element.type === "verification" ||
				element.type === "verification_code";
			let modeChanged = false;
			if (element.boxMode === "scale" && textLike) {
				const family = element.family.trim() || "Poppins";
				const weight = element.weight;
				const boldWeight = Math.max(700, Math.min(900, weight + 300));
				const normal = measure.metrics(family, weight);
				const bold = measure.metrics(family, boldWeight);
				const ascent = Math.max(normal.ascent, bold.ascent);
				const descent = Math.max(normal.descent, bold.descent);
				const measureFor = (
					value: string,
					isBold: boolean,
					size: number,
				) => measure(value, family, isBold ? boldWeight : weight, size);

				if (previousMode !== "scale") {
					const size = estimateFontSizeForBox({
						text: resolvePreviewText(elementRawText(element)),
						maxWidth: element.w * PAGE_WIDTH_PT,
						maxHeight: element.h * PAGE_HEIGHT_PT,
						lineHeight: element.lineHeight,
						ascent,
						descent,
						minSize: 4,
						maxSize: 144,
						measure: measureFor,
					});
					modeChanged = true;
					if (Math.abs(size - element.fontSizePt) > 0.1) {
						updates.push({ id: element.id, size });
					}
					fontSizeRef.current.set(element.id, size);
				} else if (
					previousSize !== undefined &&
					Math.abs(previousSize - element.fontSizePt) > 0.01 &&
					!skipBoxResizeRef.current.has(element.id)
				) {
					const fitted = layoutCertificateText({
						text: resolvePreviewText(elementRawText(element)),
						size: element.fontSizePt,
						minSize: element.fontSizePt,
						maxWidth: element.w * PAGE_WIDTH_PT,
						maxHeight: Number.POSITIVE_INFINITY,
						maxLines: null,
						lineHeight: element.lineHeight,
						ascent,
						descent,
						overflow: "ellipsis",
						measure: measureFor,
					});
					const lines = Math.max(1, fitted.lines.length);
					const heightPt =
						((lines - 1) * element.lineHeight + ascent + descent) *
						element.fontSizePt;
					const bottom = element.y + element.h;
					const maxHeight =
						element.anchor === "bottom" ? bottom : 1 - element.y;
					const nextH = Math.min(
						maxHeight,
						Math.max(0.01, heightPt / PAGE_HEIGHT_PT),
					);
					const nextY =
						element.anchor === "bottom"
							? Math.max(0, bottom - nextH)
							: element.y;
					if (
						Math.abs(nextH - element.h) > 0.001 ||
						Math.abs(nextY - element.y) > 0.001
					) {
						updates.push({
							id: element.id,
							h: nextH,
							y: nextY,
						});
					}
				}
				if (!modeChanged) {
					fontSizeRef.current.set(element.id, element.fontSizePt);
				}
			} else {
				fontSizeRef.current.set(element.id, element.fontSizePt);
			}
			skipBoxResizeRef.current.delete(element.id);
			boxModeRef.current.set(element.id, element.boxMode);
		}
		if (updates.length > 0) {
			onPatch((draft) => {
				for (const update of updates) {
					const target = draft.elements.find(
						(item) => item.id === update.id,
					);
					if (!target) continue;
					if (update.size !== undefined) {
						target.fontSizePt = update.size;
					}
					if (update.h !== undefined) target.h = update.h;
					if (update.y !== undefined) target.y = update.y;
				}
			}, false);
		}
	}, [layout.elements, measure, onPatch]);

	const rectOf = (element: CertificateTemplateElement): RelRect => ({
		x: element.x,
		y: element.y,
		w: element.w,
		h: element.h,
	});

	const viewportWidth = viewportSize.w;
	const unit = view.w / (viewportWidth > 0 ? viewportWidth : 1000);
	const snapTolerance = SNAP_PX * unit;
	const gridTolerance = GRID_SNAP_PX * unit;
	const dragThreshold = DRAG_THRESHOLD_PX * unit;
	const marqueeThreshold = MARQUEE_THRESHOLD_PX * unit;

	const toRel = (clientX: number, clientY: number) => {
		const el = viewportRef.current;
		if (!el) return { x: 0, y: 0 };
		const rect = el.getBoundingClientRect();
		return viewToPage(
			viewRef.current,
			(clientX - rect.left) / rect.width,
			(clientY - rect.top) / rect.height,
		);
	};

	/**
	 * Retângulo visível do elemento em fração do viewport. Quando o elemento
	 * é maior que a área visível, corta nas bordas — é a moldura em que as
	 * alças ficam para continuarem alcançáveis.
	 */
	const visibleFrame = (element: CertificateTemplateElement) => {
		const left = Math.max(element.x, view.x);
		const top = Math.max(element.y, view.y);
		const right = Math.min(element.x + element.w, view.x + view.w);
		const bottom = Math.min(element.y + element.h, view.y + view.w);
		return {
			left: (left - view.x) / view.w,
			top: (top - view.y) / view.w,
			width: Math.max(0, right - left) / view.w,
			height: Math.max(0, bottom - top) / view.w,
		};
	};

	const beginPan = (event: React.PointerEvent) => {
		if (event.button !== 0 && event.button !== 1) return;
		event.preventDefault();
		event.stopPropagation();
		const el = viewportRef.current;
		if (!el) return;
		panRef.current = {
			pointerId: event.pointerId,
			startX: event.clientX,
			startY: event.clientY,
			view: viewRef.current,
		};
		setPanning(true);
		el.setPointerCapture(event.pointerId);
	};

	const movePan = (event: React.PointerEvent) => {
		const pan = panRef.current;
		if (!pan || pan.pointerId !== event.pointerId) return;
		event.preventDefault();
		const width = viewportSizeRef.current.w;
		if (width <= 0) return;
		commitView(
			clampView(
				panByPixels(
					pan.view,
					event.clientX - pan.startX,
					event.clientY - pan.startY,
					width,
				),
				viewLimits(width),
			),
		);
	};

	const endPan = (event: React.PointerEvent) => {
		const pan = panRef.current;
		if (!pan || pan.pointerId !== event.pointerId) return;
		panRef.current = null;
		setPanning(false);
		const el = viewportRef.current;
		if (el?.hasPointerCapture(event.pointerId)) {
			el.releasePointerCapture(event.pointerId);
		}
	};

	const fitToView = () => {
		viewModeRef.current = "fit";
		setViewMode("fit");
		commitView(fitView(PAD));
	};

	const zoomBy = (factor: number) => {
		const width = viewportSizeRef.current.w;
		const limits = viewLimits(width);
		viewModeRef.current = "custom";
		setViewMode("custom");
		commitView(
			zoomAt(viewRef.current, factor, 0.5, 0.5, limits.minW, limits.maxW),
		);
	};

	const zoomToPercent = (percent: number) => {
		const width = viewportSizeRef.current.w;
		if (width <= 0) return;
		const targetW = widthForZoom(percent, width, CERT_PAGE_WIDTH_PX);
		const limits = viewLimits(width);
		const current = viewRef.current;
		viewModeRef.current = "custom";
		setViewMode("custom");
		commitView(
			zoomAt(
				current,
				current.w / targetW,
				0.5,
				0.5,
				limits.minW,
				limits.maxW,
			),
		);
	};

	const begin = (
		event: React.PointerEvent,
		id: string,
		mode: "move" | "resize",
		handle: ResizeHandle | null = null,
	) => {
		if (event.button !== 0) return;
		event.stopPropagation();
		// Alças sempre redimensionam. Ctrl/Cmd/Shift só fazem seleção
		// aditiva no corpo do elemento e podem ficar presos depois do
		// zoom com Ctrl+roda.
		const additive =
			mode === "move" &&
			(event.shiftKey || event.metaKey || event.ctrlKey);
		if (additive) {
			event.preventDefault();
			onSelect(id, true);
			return;
		}
		const element = layout.elements.find((item) => item.id === id);
		if (!element) return;
		if (element.locked) {
			if (!selectedIds.includes(id)) onSelect(id, false);
			return;
		}
		svgRef.current?.focus({ preventScroll: true });
		const ids =
			mode === "resize"
				? [id]
				: selectedIds.includes(id)
					? selectedIds
					: [id];
		const lockedIds = new Set(
			layout.elements
				.filter((item) => item.locked)
				.map((item) => item.id),
		);
		const movableIds = ids.filter((itemId) => !lockedIds.has(itemId));
		if (movableIds.length === 0) return;
		if (!selectedIds.includes(id)) onSelect(id, false);
		const origins = new Map<string, RelRect>();
		for (const item of layout.elements) {
			if (movableIds.includes(item.id)) {
				origins.set(item.id, rectOf(item));
			}
		}
		const group = unionRects([...origins.values()]);
		if (!group) return;
		const point = toRel(event.clientX, event.clientY);
		const scaleFont =
			mode === "resize" &&
			element.boxMode === "scale" &&
			(element.type === "text" ||
				element.type === "dynamic_field" ||
				element.type === "verification" ||
				element.type === "verification_code");
		dragRef.current = {
			ids: movableIds,
			mode,
			handle,
			pointerId: event.pointerId,
			startX: point.x,
			startY: point.y,
			group,
			origins,
			baseFontSizePt: element.fontSizePt,
			scaleFont,
			pushed: false,
		};
	};

	const beginMarquee = (event: React.PointerEvent) => {
		if (event.button !== 0) return;
		svgRef.current?.focus({ preventScroll: true });
		const point = toRel(event.clientX, event.clientY);
		marqueeRef.current = {
			startX: point.x,
			startY: point.y,
			currentX: point.x,
			currentY: point.y,
			additive: event.shiftKey || event.metaKey || event.ctrlKey,
			moved: false,
		};
		viewportRef.current?.setPointerCapture(event.pointerId);
	};

	const move = (event: React.PointerEvent) => {
		const marqueeState = marqueeRef.current;
		if (marqueeState) {
			const point = toRel(event.clientX, event.clientY);
			marqueeState.currentX = point.x;
			marqueeState.currentY = point.y;
			const rect = rectFromPoints(
				marqueeState.startX,
				marqueeState.startY,
				point.x,
				point.y,
			);
			if (rect.w > marqueeThreshold || rect.h > marqueeThreshold) {
				marqueeState.moved = true;
			}
			setMarquee(rect);
			return;
		}

		const drag = dragRef.current;
		if (!drag) return;
		const point = toRel(event.clientX, event.clientY);
		const rawDx = point.x - drag.startX;
		const rawDy = point.y - drag.startY;
		if (
			Math.abs(rawDx) < dragThreshold &&
			Math.abs(rawDy) < dragThreshold &&
			!drag.pushed
		)
			return;

		// Captura tardia: um clique simples (e o duplo clique) nunca
		// sequestra o ponteiro, então o onDoubleClick do elemento dispara.
		if (!drag.pushed) {
			try {
				viewportRef.current?.setPointerCapture(drag.pointerId);
			} catch {
				// Ponteiro já liberado (ex.: duplo clique rápido).
			}
		}
		const pushHistory = !drag.pushed;
		drag.pushed = true;

		if (drag.mode === "move") {
			const rawGroup = {
				...drag.group,
				x: drag.group.x + rawDx,
				y: drag.group.y + rawDy,
			};
			const moving: RelRect[] = [];
			for (const id of drag.ids) {
				const origin = drag.origins.get(id);
				if (!origin) continue;
				moving.push({
					x: origin.x + rawDx,
					y: origin.y + rawDy,
					w: origin.w,
					h: origin.h,
				});
			}
			// O grupo entra além de cada item: o centro do grupo pode não
			// coincidir com nenhuma borda individual.
			moving.push(rawGroup);
			const others = layout.elements
				.filter(
					(element) =>
						element.enabled && !drag.ids.includes(element.id),
				)
				.map(rectOf);
			const snap = snapRelRects(moving, {
				others,
				tolerance: snapTolerance,
				gridStep: showGrid ? gridStep : undefined,
				gridTolerance,
			});
			setGuides(snap.guides);
			const dx = rawDx + snap.dx;
			const dy = rawDy + snap.dy;
			onPatch((draft) => {
				for (const id of drag.ids) {
					const origin = drag.origins.get(id);
					const target = draft.elements.find(
						(element) => element.id === id,
					);
					if (!origin || !target) continue;
					target.x = Math.max(
						0,
						Math.min(1 - origin.w, origin.x + dx),
					);
					target.y = Math.max(
						0,
						Math.min(1 - origin.h, origin.y + dy),
					);
				}
			}, pushHistory);
			return;
		}

		const id = drag.ids[0];
		const origin = id ? drag.origins.get(id) : undefined;
		if (!id || !origin || !drag.handle) return;
		const handle = drag.handle;
		const west = handle.includes("w");
		const east = handle.includes("e");
		const north = handle.includes("n");
		const south = handle.includes("s");
		const probe = {
			x: west
				? origin.x + rawDx
				: east
					? origin.x + origin.w + rawDx
					: origin.x,
			y: north
				? origin.y + rawDy
				: south
					? origin.y + origin.h + rawDy
					: origin.y,
			w: 0,
			h: 0,
		};
		const others = layout.elements
			.filter((element) => element.enabled && element.id !== id)
			.map(rectOf);
		const snap = snapRelRects([probe], {
			others,
			tolerance: snapTolerance,
			gridStep: showGrid ? gridStep : undefined,
			gridTolerance,
		});
		const adjDx = rawDx + (west || east ? snap.dx : 0);
		const adjDy = rawDy + (north || south ? snap.dy : 0);
		const next = resizeRelRect(origin, handle, adjDx, adjDy, 0.02);
		setGuides(
			snap.guides.filter(
				(guide) =>
					((west || east) && guide.axis === "v") ||
					((north || south) && guide.axis === "h"),
			),
		);
		if (drag.scaleFont) skipBoxResizeRef.current.add(id);
		onPatch((draft) => {
			const target = draft.elements.find((item) => item.id === id);
			if (!target) return;
			target.x = next.x;
			target.y = next.y;
			target.w = next.w;
			target.h = next.h;
			if (
				drag.scaleFont &&
				drag.baseFontSizePt !== undefined &&
				origin.h > 1e-6
			) {
				const ratio = next.h / origin.h;
				target.fontSizePt = Math.max(
					4,
					Math.min(144, drag.baseFontSizePt * ratio),
				);
			}
		}, pushHistory);
	};

	const end = (event: React.PointerEvent) => {
		if (viewportRef.current?.hasPointerCapture(event.pointerId)) {
			viewportRef.current.releasePointerCapture(event.pointerId);
		}
		const marqueeState = marqueeRef.current;
		marqueeRef.current = null;
		setMarquee(null);
		if (marqueeState) {
			if (!marqueeState.moved) {
				if (!marqueeState.additive) onSelect(null);
				return;
			}
			const rect = rectFromPoints(
				marqueeState.startX,
				marqueeState.startY,
				marqueeState.currentX,
				marqueeState.currentY,
			);
			const hits = rectsInMarquee(
				rect,
				layout.elements
					.filter((element) => element.enabled)
					.map((element) => ({
						id: element.id,
						rect: rectOf(element),
					})),
			).map((item) => item.id);
			const next = marqueeState.additive
				? [...new Set([...selectedIds, ...hits])]
				: hits;
			if (onSelectMany) onSelectMany(next);
			else onSelect(next[0] ?? null);
			return;
		}
		dragRef.current = null;
		setGuides([]);
	};

	const onKeyDown = (event: React.KeyboardEvent) => {
		if (event.key === "Escape") {
			if (marqueeRef.current) {
				marqueeRef.current = null;
				setMarquee(null);
			}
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
			else if (event.key === "-" || event.key === "_") zoomBy(1 / 1.25);
			else if (event.key === "0") fitToView();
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
				const next = moveRelRect(rectOf(target), dx, dy);
				target.x = next.x;
				target.y = next.y;
			}
		}, true);
	};

	const gridLines: React.ReactNode[] = [];
	if (showGrid && gridStep > 0) {
		for (let x = gridStep; x < 1; x += gridStep) {
			gridLines.push(
				<line
					key={`v${x.toFixed(3)}`}
					x1={x}
					y1={0}
					x2={x}
					y2={1 / ASPECT}
					stroke="#64748b"
					strokeOpacity={0.18}
					strokeWidth={1.25 * unit}
				/>,
			);
		}
		const h = 1 / ASPECT;
		for (let y = gridStep / ASPECT; y < h; y += gridStep / ASPECT) {
			gridLines.push(
				<line
					key={`h${y.toFixed(3)}`}
					x1={0}
					y1={y}
					x2={1}
					y2={y}
					stroke="#64748b"
					strokeOpacity={0.18}
					strokeWidth={1.25 * unit}
				/>,
			);
		}
	}

	const visibleElements = layout.elements.filter(
		(element) => element.enabled,
	);
	const selectedElements = visibleElements.filter((element) =>
		selectedIds.includes(element.id),
	);
	const selectionGroup =
		selectedElements.length > 1
			? unionRects(selectedElements.map(rectOf))
			: null;

	const hitbox = (element: CertificateTemplateElement) => {
		const box = {
			x: element.x,
			y: toViewY(element.y),
			w: element.w,
			h: toViewHeight(element.h),
		};
		const selected = selectedIds.includes(element.id);
		const hovered = element.id === hoverId && !selected;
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
				onPointerDown={(event) => begin(event, element.id, "move")}
				onDoubleClick={(event) => {
					event.stopPropagation();
					if (!element.locked) onEditText?.(element.id);
				}}
				onContextMenu={(event) => {
					onContextMenu?.(event, element.id);
				}}
				onPointerEnter={() => setHoverId(element.id)}
				onPointerLeave={() =>
					setHoverId((current) =>
						current === element.id ? null : current,
					)
				}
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
					stroke={selected ? "#2563eb" : "#475569"}
					strokeOpacity={selected ? 1 : hovered ? 0.9 : 0.5}
					strokeWidth={selected ? 3 * unit : 1.5 * unit}
					strokeDasharray={
						selected ? undefined : `${8 * unit} ${6 * unit}`
					}
					pointerEvents="none"
				/>
			</g>
		);
	};

	const content = (element: CertificateTemplateElement, index: number) => {
		const box = {
			x: element.x,
			y: toViewY(element.y),
			w: element.w,
			h: toViewHeight(element.h),
		};
		const clip = `url(#cert-clip-${index})`;
		const hidden = editingId === element.id;
		if (!element.enabled) return null;

		if (element.type === "image") {
			return element.imageUrl ? (
				<image
					href={element.imageUrl}
					x={box.x}
					y={box.y}
					width={box.w}
					height={box.h}
					preserveAspectRatio="none"
				/>
			) : (
				<ScaledSvgText
					x={box.x + box.w / 2}
					y={box.y + box.h / 2}
					textAnchor="middle"
					fontSize={0.018}
					fill="#475569"
				>
					Imagem
				</ScaledSvgText>
			);
		}

		if (element.type === "qr") {
			return (
				<g clipPath={clip}>
					{(() => {
						const side = Math.min(box.w, box.h);
						return (
							<QrPattern
								x={box.x + (box.w - side) / 2}
								y={box.y + (box.h - side) / 2}
								size={side}
								payload={SAMPLE_URL}
							/>
						);
					})()}
				</g>
			);
		}

		if (element.type === "verification") {
			const showQr = element.showQr ?? true;
			const qrSide = (element.qrSizeMm ?? 15) / 297;
			const corner = element.qrCorner ?? "bottom-right";
			const qrOnLeft = corner === "bottom-left" || corner === "top-left";
			const qrX = qrOnLeft ? box.x : box.x + box.w - qrSide;
			const qrY =
				corner === "top-right" || corner === "top-left"
					? box.y
					: box.y + box.h - qrSide;
			const gapPt = showQr ? 2 * MM_TO_PT : 0;
			const messageWidthPt = showQr
				? Math.max(
						0,
						element.w * PAGE_WIDTH_PT -
							(element.qrSizeMm ?? 15) * MM_TO_PT -
							gapPt,
					)
				: element.w * PAGE_WIDTH_PT;
			const size = Math.max(7, element.fontSizePt);
			const messageHeightPt = Math.max(
				0,
				element.h * PAGE_HEIGHT_PT - size * 1.8,
			);
			const message = resolvePreviewText(elementRawText(element));
			const codeY = box.y + box.h - (size * 0.4) / PAGE_WIDTH_PT;
			const codeWidth = messageWidthPt / PAGE_WIDTH_PT;
			// 1 unidade do viewBox = PAGE_WIDTH_PT pt nos dois eixos.
			const messageBoxH = Math.max(0, messageHeightPt / PAGE_WIDTH_PT);
			const messageX = qrOnLeft
				? box.x + qrSide + gapPt / PAGE_WIDTH_PT
				: box.x;
			const codeFontSize = size / PAGE_WIDTH_PT;
			const { base: codeBaseFontSize, scale: codeFontScale } =
				svgFontBase(codeFontSize);
			const codeScaled = Math.abs(codeFontScale - 1) > 1e-4;
			const codeAnchorX =
				element.align === "center"
					? messageX + codeWidth / 2
					: element.align === "right"
						? messageX + codeWidth
						: messageX;
			return (
				<g clipPath={clip}>
					{showQr ? (
						<QrPattern
							x={qrX}
							y={qrY}
							size={qrSide}
							payload={SAMPLE_URL}
						/>
					) : null}
					{!hidden && measure && message ? (
						<TextBlock
							element={{
								...element,
								fontSizePt: size,
								minFontSizePt: 7,
							}}
							text={message}
							measure={measure}
							box={{
								x: messageX,
								y: box.y,
								w: codeWidth,
								h: messageBoxH,
							}}
							maxWidthPt={messageWidthPt}
							maxHeightPt={messageHeightPt}
							anchor="top"
							pxUnit={unit}
						/>
					) : null}
					{!hidden && (element.showCode ?? true) ? (
						<g
							transform={
								codeScaled
									? `translate(${codeAnchorX} ${codeY}) scale(${codeFontScale})`
									: undefined
							}
						>
							<text
								x={codeScaled ? 0 : codeAnchorX}
								y={codeScaled ? 0 : codeY}
								textAnchor={
									element.align === "center"
										? "middle"
										: element.align === "right"
											? "end"
											: "start"
								}
								fontFamily={element.family || "Poppins"}
								fontWeight={element.weight >= 600 ? 700 : 400}
								fontSize={`${codeBaseFontSize.toFixed(8)}px`}
								fill={element.color}
							>
								ABCD-EFGH-JKLM
							</text>
						</g>
					) : null}
				</g>
			);
		}

		if (hidden) return null;
		return measure ? (
			<g clipPath={clip}>
				<TextBlock
					element={element}
					text={resolvePreviewText(elementRawText(element))}
					measure={measure}
					box={box}
					maxWidthPt={element.w * PAGE_WIDTH_PT}
					maxHeightPt={element.h * PAGE_HEIGHT_PT}
					anchor={element.anchor}
					pxUnit={unit}
				/>
			</g>
		) : null;
	};

	const frame = viewBoxOf(view, ASPECT);
	const zoom = zoomPercent(view, viewportSize.w, CERT_PAGE_WIDTH_PX);

	return (
		<div
			ref={viewportRef}
			className="relative w-full touch-none rounded-md bg-slate-200 select-none"
			style={{
				aspectRatio: "297 / 210",
				containerType: "inline-size",
				cursor: panning ? "grabbing" : spaceReady ? "grab" : undefined,
			}}
			onPointerEnter={() => {
				hoveringRef.current = true;
			}}
			onPointerLeave={() => {
				hoveringRef.current = false;
			}}
			onPointerDownCapture={(event) => {
				const target = event.target as HTMLElement | null;
				if (target?.closest("[data-canvas-ui]")) return;
				if (
					event.button === 1 ||
					(event.button === 0 && spaceReadyRef.current)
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
				move(event);
			}}
			onPointerUp={(event) => {
				endPan(event);
				end(event);
			}}
			onPointerCancel={(event) => {
				endPan(event);
				end(event);
			}}
		>
			<div className="absolute inset-0 overflow-hidden rounded-md">
				<svg
					ref={svgRef}
					viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`}
					className="block h-full w-full touch-none outline-none select-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
					onPointerDown={beginMarquee}
					onContextMenu={(event) => {
						onContextMenu?.(event, null);
					}}
					onKeyDown={onKeyDown}
					// oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- svg tem role=application e trata setas do teclado; foco é funcional
					tabIndex={0}
					role="application"
					aria-label="Editor do certificado (setas movem, Shift+clique seleciona vários, espaço arrasta, +/- zoom)"
				>
					<defs>
						{layout.elements.map((element, index) => (
							<clipPath
								key={element.id}
								id={`cert-clip-${index}`}
							>
								<rect
									x={element.x - CLIP_SAFETY}
									y={toViewY(element.y) - CLIP_SAFETY}
									width={element.w + CLIP_SAFETY * 2}
									height={
										toViewHeight(element.h) +
										CLIP_SAFETY * 2
									}
								/>
							</clipPath>
						))}
					</defs>

					<rect
						x={0}
						y={0}
						width={1}
						height={1 / ASPECT}
						fill="#fff"
					/>
					{layout.artworkUrl &&
					!/\.pdf(?:[?#]|$)/i.test(layout.artworkUrl) ? (
						<image
							href={layout.artworkUrl}
							x={0}
							y={0}
							width={1}
							height={1 / ASPECT}
							preserveAspectRatio="none"
						/>
					) : layout.artworkUrl ? (
						<>
							<rect
								x={0}
								y={0}
								width={1}
								height={1 / ASPECT}
								fill="#f1f5f9"
							/>
							<ScaledSvgText
								x={0.5}
								y={0.5 / ASPECT}
								textAnchor="middle"
								fontSize={0.022}
								fill="#64748b"
							>
								Arte em PDF — use “Gerar amostra” para ver o
								resultado
							</ScaledSvgText>
						</>
					) : (
						<ScaledSvgText
							x={0.5}
							y={0.5 / ASPECT}
							textAnchor="middle"
							fontSize={0.022}
							fill="#64748b"
						>
							Envie a arte de fundo para começar
						</ScaledSvgText>
					)}
					<g>{gridLines}</g>

					{/* Conteúdo: nunca intercepta ponteiro. */}
					<g pointerEvents="none">
						{layout.elements.map((element, index) => (
							<g key={element.id}>{content(element, index)}</g>
						))}
					</g>

					{/* Interação: não selecionados primeiro, selecionados por último. */}
					<g>
						{visibleElements
							.filter(
								(element) => !selectedIds.includes(element.id),
							)
							.map(hitbox)}
						{visibleElements
							.filter((element) =>
								selectedIds.includes(element.id),
							)
							.map(hitbox)}
					</g>

					{/* Contornos e alças sempre acima de todo o conteúdo. */}
					<g pointerEvents="none">
						{selectedElements.map((element) => (
							<rect
								key={`outline-${element.id}`}
								x={element.x}
								y={toViewY(element.y)}
								width={element.w}
								height={toViewHeight(element.h)}
								fill="none"
								stroke="#2563eb"
								strokeWidth={3 * unit}
							/>
						))}
					</g>

					{selectionGroup ? (
						<rect
							x={selectionGroup.x}
							y={toViewY(selectionGroup.y)}
							width={selectionGroup.w}
							height={toViewHeight(selectionGroup.h)}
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
									y1={toViewY(guide.position)}
									x2={frame.x + frame.w}
									y2={toViewY(guide.position)}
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
							y={toViewY(marquee.y)}
							width={marquee.w}
							height={toViewHeight(marquee.h)}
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
				</svg>
			</div>
			<div
				data-canvas-ui
				className="bg-background/95 absolute right-2 bottom-2 z-20 flex items-center gap-1 rounded-md border p-1 shadow-md backdrop-blur"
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
					{viewportSize.w > 0 ? `${Math.round(zoom)}%` : "—"}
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
			{selectedElements.length === 1
				? (() => {
						const element = selectedElements[0]!;
						const frame = visibleFrame(element);
						if (frame.width <= 0 || frame.height <= 0) {
							return null;
						}
						const clipped =
							element.x < view.x - 1e-9 ||
							element.y < view.y - 1e-9 ||
							element.x + element.w > view.x + view.w + 1e-9 ||
							element.y + element.h > view.y + view.w + 1e-9;
						return (
							<div className="pointer-events-none absolute inset-0 z-30">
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
									? HANDLES.map((handle) => (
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
													begin(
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
					})()
				: null}
		</div>
	);
}
