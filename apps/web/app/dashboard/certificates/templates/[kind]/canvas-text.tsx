"use client";

import { memo, useMemo, type SVGProps } from "react";

import {
	CERTIFICATE_WIDTH_SAFETY_PT,
	collectTextWeights,
	layoutCertificateText,
} from "@verific/api/certificates/text-layout";
import { encodeQrModules } from "@verific/document-editor";
import type { CertificateTemplateElement } from "@verific/drizzle/certificate-template";

import { CERT_PAGE_WIDTH_PT as PAGE_WIDTH_PT } from "@/lib/certificates/canvas-geometry";
import {
	measureRenderedText,
	resolveCatalogWeight,
	type CertificateMeasure,
} from "@/lib/certificates/text-measure";

/** URL de amostra usada no QR da prévia. */
export const SAMPLE_URL = "https://verific.app.br/validar/ABCDEFGHJKLM";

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
	verification_url: "https://verific.app.br/validar",
	issue_date: "01 de novembro de 2026",
	date_range: "dos dias 26 a 30 de outubro de 2026",
	activity_title: "Mesa Redonda “A Cena”",
	activity_type: "mesa redonda",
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

/**
 * Firefox/Zen quantiza `font-size` de SVG para 1/60 de unidade (1 app
 * unit). Neste viewBox, fontes pequenas eram arredondadas para ~14pt e
 * pintadas fora do tamanho ajustado. Para evitar isso, o texto é pintado
 * em um múltiplo exato de 1/60 e o grupo aplica a escala final.
 */
const SVG_FONT_UNITS_PER_USER = 60;

function svgFontBase(fontSize: number): { base: number; scale: number } {
	const units = Math.max(1, Math.round(fontSize * SVG_FONT_UNITS_PER_USER));
	const base = units / SVG_FONT_UNITS_PER_USER;
	return { base, scale: fontSize / base };
}

export function ScaledSvgText({
	x,
	y,
	fontSize,
	children,
	...props
}: SVGProps<SVGTextElement> & {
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

interface TextLayoutInput {
	text: string;
	measure: CertificateMeasure;
	family: string;
	weight: number;
	/** Faces que o texto usa, já encaixadas no que a família embarca. */
	weights: number[];
	size: number;
	minSize: number;
	maxLines: number | null;
	lineHeight: number;
	overflow: "ellipsis" | "shrink";
	maxWidthPt: number;
	maxHeightPt: number;
}

/**
 * Calcula linhas e tamanho final uma vez por combinação de texto/caixa.
 * Fica fora do componente para o `useMemo` do `TextBlock` só refazer o
 * trabalho quando algo que afeta o layout muda (não em pan/zoom).
 */
function computeTextLayout({
	text,
	measure,
	family,
	weight,
	weights,
	size,
	minSize,
	maxLines,
	lineHeight,
	overflow,
	maxWidthPt,
	maxHeightPt,
}: TextLayoutInput) {
	// Cada peso usado pode ter tinta mais alta/baixa; usa o envelope de todas
	// as faces para que nenhuma linha seja cortada.
	const fontMetrics = weights.reduce(
		(envelope, faceWeight) => {
			const metrics = measure.metrics(family, faceWeight);
			return {
				ascent: Math.max(envelope.ascent, metrics.ascent),
				descent: Math.max(envelope.descent, metrics.descent),
			};
		},
		{ ascent: 0, descent: 0 },
	);
	const layoutAt = (availableWidthPt: number) =>
		layoutCertificateText({
			text,
			weight,
			size,
			minSize,
			maxWidth: availableWidthPt,
			maxHeight: maxHeightPt,
			maxLines,
			lineHeight,
			ascent: fontMetrics.ascent,
			descent: fontMetrics.descent,
			overflow,
			measure: (value, runWeight, valueSize) =>
				measure(
					value,
					family,
					resolveCatalogWeight(family, runWeight),
					valueSize,
				),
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
							run.weight,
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
	return { fitted, fontMetrics };
}

/** Bloco de texto renderizado com as MESMAS linhas/tamanho do PDF. */
export const TextBlock = memo(function TextBlock({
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
	const family = element.family.trim() || "Poppins";
	// Pesos que este texto realmente usa, já encaixados nas faces da família:
	// é o que mede, o que decide a tinta e o que o SVG pinta.
	const weights = useMemo(
		() =>
			collectTextWeights(text, weight).map((value) =>
				resolveCatalogWeight(family, value),
			),
		[text, weight, family],
	);
	const scaleMode = element.boxMode === "scale";
	const layoutSize = scaleMode
		? element.fontSizePt
		: Math.max(element.minFontSizePt, element.fontSizePt);
	const layoutMinSize = scaleMode
		? element.fontSizePt
		: element.minFontSizePt;
	const layoutMaxLines = scaleMode ? null : element.maxLines;
	// O overflow vale nos dois modos: no escala, "shrink" reduz o conteúdo
	// real (que pode ser maior que o texto de amostra do editor) até caber.
	const layoutOverflow = element.overflow;
	const { fitted, fontMetrics } = useMemo(
		() =>
			computeTextLayout({
				text,
				measure,
				family,
				weight,
				weights,
				size: layoutSize,
				minSize: layoutMinSize,
				maxLines: layoutMaxLines,
				lineHeight: element.lineHeight,
				overflow: layoutOverflow,
				maxWidthPt,
				maxHeightPt,
			}),
		[
			text,
			measure,
			family,
			weight,
			weights,
			layoutSize,
			layoutMinSize,
			layoutMaxLines,
			element.lineHeight,
			layoutOverflow,
			maxWidthPt,
			maxHeightPt,
		],
	);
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
				// O SVG pinta a linha com o próprio motor de fontes; usar a
				// largura medida no canvas para alinhar à direita/centro pode
				// deixar a linha alguns pixels fora do lugar. Alinha pela
				// largura realmente pintada.
				const paintedWidthPt = line.runs.reduce(
					(total, run) =>
						total +
						measureRenderedText(
							run.text,
							family,
							resolveCatalogWeight(family, run.weight),
							fitted.size,
						),
					0,
				);
				const lineWidth =
					(paintedWidthPt > 0 ? paintedWidthPt : line.width) /
					PAGE_WIDTH_PT;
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
										fontWeight={resolveCatalogWeight(
											family,
											run.weight,
										)}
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
				/* Marca de corte: o texto não coube no bloco. Tem rótulo porque
				   um ponto colorido sem explicação não diz nada a quem olha. */
				<circle
					cx={box.x + box.w - 8 * pxUnit}
					cy={box.y + 8 * pxUnit}
					r={6 * pxUnit}
					fill="#dc2626"
					stroke="#ffffff"
					strokeWidth={1.5 * pxUnit}
					pointerEvents="none"
					role="img"
					aria-label="Texto não coube neste bloco"
				>
					<title>Texto não coube neste bloco</title>
				</circle>
			) : null}
		</>
	);
});

export const QrPattern = memo(function QrPattern({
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
