"use client";

import { useEffect, useMemo, useState } from "react";

import { PDF } from "@libpdf/core";

import {
	CERTIFICATE_FALLBACK_ASCENT,
	CERTIFICATE_FALLBACK_DESCENT,
	collectTextWeights,
	resolveRunWeight,
} from "@verific/api/certificates/text-layout";
import { resolveFontWeight } from "@verific/document-editor";
import { getFont as getCatalogFont } from "@verific/fonts/catalog";

import { getBadgeFontLoader } from "@/lib/badges/client";

/**
 * Medição de texto do certificado no navegador usando os MESMOS bytes TTF e
 * a MESMA API do renderer (`widthOfTextAtSize` do LibPDF). É isso que faz a
 * prévia quebrar linhas e reduzir a fonte exatamente como o PDF.
 *
 * A medição é em pontos (pt), igual ao servidor.
 */

export type CertificateMeasure = {
	(text: string, family: string, weight: number, sizePt: number): number;
	/**
	 * Métricas verticais da fonte em múltiplos de `size` (1 = um em).
	 * `ascent` vai da linha de base ao topo da tinta; `descent`, da linha
	 * de base ao fundo. São usadas para ancorar/bloquear o texto dentro da
	 * caixa sem cortar acentos e descendentes.
	 */
	metrics(family: string, weight: number): FontVerticalMetrics;
};

/**
 * Peso que a família realmente embarca, pela regra do CSS Fonts 4 — a mesma
 * escolha que o PDF faz do outro lado. Pedir 500 a uma família que só tem 400
 * e 700 baixaria um arquivo inexistente; aqui a prévia passaria a mentir.
 */
export function resolveCatalogWeight(
	family: string,
	requested: number,
): number {
	const entry = getCatalogFont(family);
	return resolveFontWeight(requested, entry?.weights ?? [400, 700]);
}

export interface FontVerticalMetrics {
	ascent: number;
	descent: number;
}

interface EmbeddedMeasureFont {
	widthOfTextAtSize(text: string, size: number): number;
	descriptor?: { ascent: number; descent: number } | null;
}

const FALLBACK_METRICS: FontVerticalMetrics = {
	ascent: CERTIFICATE_FALLBACK_ASCENT,
	descent: CERTIFICATE_FALLBACK_DESCENT,
};

function metricsFromDescriptor(
	font: EmbeddedMeasureFont | undefined,
): FontVerticalMetrics {
	const descriptor = font?.descriptor;
	if (!descriptor) return FALLBACK_METRICS;
	const ascent = descriptor.ascent / 1000;
	const descent = -descriptor.descent / 1000;
	if (
		!Number.isFinite(ascent) ||
		!Number.isFinite(descent) ||
		ascent <= 0 ||
		descent < 0
	) {
		return FALLBACK_METRICS;
	}
	return { ascent, descent };
}

function withMetrics(
	measure: (
		text: string,
		family: string,
		weight: number,
		sizePt: number,
	) => number,
	metrics: (family: string, weight: number) => FontVerticalMetrics,
): CertificateMeasure {
	return Object.assign(measure, { metrics });
}

const PT_TO_CSS_PX = 96 / 72;
const SVG_MEASURE_CACHE_LIMIT = 5000;
let svgMeasureProbe: { text: SVGTextElement } | null = null;
let svgMeasureStyle = "";
const svgMeasureCache = new Map<string, number>();

function ensureSvgMeasureProbe(): SVGTextElement | null {
	if (typeof document === "undefined") return null;
	if (svgMeasureProbe) return svgMeasureProbe.text;
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.setAttribute("width", "1000");
	svg.setAttribute("height", "200");
	svg.setAttribute("aria-hidden", "true");
	svg.style.position = "absolute";
	svg.style.left = "-100000px";
	svg.style.top = "0";
	svg.style.visibility = "hidden";
	svg.style.overflow = "hidden";
	svg.style.pointerEvents = "none";
	const text = document.createElementNS("http://www.w3.org/2000/svg", "text");
	text.setAttribute("xml:space", "preserve");
	svg.appendChild(text);
	document.body.appendChild(svg);
	svgMeasureProbe = { text };
	return text;
}

/**
 * Mede a largura com o MESMO motor que pinta o SVG do canvas.
 *
 * A medição por canvas 2D é rápida, mas em alguns navegadores a fonte
 * resolvida no canvas não é a mesma que o SVG herda (fonte local x fonte
 * embutida, fallback diferente etc.). Quando isso acontece o layout acha
 * que a linha cabe, o SVG pinta mais largo e o recorte corta o texto.
 * Esta medição é usada como conferência final, algumas linhas por bloco.
 */
export function measureRenderedText(
	text: string,
	family: string,
	weight: number,
	sizePt: number,
): number {
	if (!text) return 0;
	const probe = ensureSvgMeasureProbe();
	if (!probe) return 0;
	const key = `${keyOf(family, weight)}#${sizePt.toFixed(2)}#${text}`;
	const cached = svgMeasureCache.get(key);
	if (cached !== undefined) return cached;
	const style = `${family}\u0000${weight}\u0000${sizePt}`;
	if (style !== svgMeasureStyle) {
		probe.setAttribute("font-family", family.trim() || "Poppins");
		probe.setAttribute("font-weight", String(weight));
		probe.setAttribute("font-style", "normal");
		probe.setAttribute("font-size", `${sizePt * PT_TO_CSS_PX}px`);
		probe.setAttribute("letter-spacing", "normal");
		svgMeasureStyle = style;
	}
	probe.textContent = text;
	let width = 0;
	try {
		width = probe.getComputedTextLength() / PT_TO_CSS_PX;
	} catch {
		width = 0;
	}
	if (!Number.isFinite(width) || width < 0) width = 0;
	if (svgMeasureCache.size > SVG_MEASURE_CACHE_LIMIT) {
		svgMeasureCache.clear();
	}
	svgMeasureCache.set(key, width);
	return width;
}

export interface FontRequirement {
	family: string;
	weight: number;
}

const scratch = PDF.create();
const embedded = new Map<string, EmbeddedMeasureFont>();
const registeredFaces = new Set<string>();
const pending = new Map<string, Promise<void>>();

function keyOf(family: string, weight: number) {
	return `${family.trim().toLowerCase()}@${weight}`;
}

async function registerFace(family: string, weight: number, bytes: Uint8Array) {
	if (typeof document === "undefined" || !("FontFace" in window)) return;
	const key = keyOf(family, weight);
	if (registeredFaces.has(key)) return;
	try {
		const face = new FontFace(family, bytes as unknown as BufferSource, {
			weight: String(weight),
			style: "normal",
		});
		await face.load();
		document.fonts.add(face);
		registeredFaces.add(key);
	} catch {
		// A medição continua correta; o SVG cai no fallback visual.
	}
}

function ensureFont(family: string, weight: number): Promise<void> {
	const key = keyOf(family, weight);
	if (embedded.has(key)) return Promise.resolve();
	const current = pending.get(key);
	if (current) return current;
	const job = (async () => {
		const bytes = await getBadgeFontLoader().getFontBytes(family, weight);
		const font = (await scratch.embedFont(
			bytes,
		)) as unknown as EmbeddedMeasureFont;
		embedded.set(key, font);
		await registerFace(family, weight, bytes);
	})().finally(() => pending.delete(key));
	pending.set(key, job);
	return job;
}

export async function loadCertificateMeasure(
	requirements: readonly FontRequirement[],
): Promise<CertificateMeasure> {
	const unique = new Map<string, FontRequirement>();
	for (const requirement of requirements) {
		unique.set(keyOf(requirement.family, requirement.weight), requirement);
	}
	// Uma fonte indisponível não invalida a prévia inteira: cai para Poppins.
	await Promise.all([
		...[...unique.values()].map(({ family, weight }) =>
			ensureFont(family, weight).catch(() => undefined),
		),
		ensureFont("Poppins", 400).catch(() => undefined),
	]);
	if (typeof document !== "undefined" && document.fonts?.ready) {
		// Garante que a conferência final (SVG) enxergue as mesmas faces
		// que o canvas acabou de registrar.
		await document.fonts.ready;
	}
	// Medição com o motor do navegador (canvas 2D + FontFace carregada): é
	// o que o SVG realmente renderiza, então a quebra de linhas da prévia
	// acompanha o que se vê — sem cortes nem buracos entre runs. O PDF usa
	// o LibPDF com os mesmos bytes TTF; a divergência residual (kerning) é
	// absorvida pela folga de largura do layout.
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	if (context) {
		const PT_TO_PX = 96 / 72;
		const METRICS_PROBE_PX = 1000;
		const metricsCache = new Map<string, FontVerticalMetrics>();
		const fontSpec = (family: string, weight: number, px: number) => {
			const sanitized = family.trim().replace(/"/g, "") || "Poppins";
			return `${weight} ${px}px "${sanitized}", "Poppins", sans-serif`;
		};
		const metricsFor = (
			family: string,
			weight: number,
		): FontVerticalMetrics => {
			const key = keyOf(family, weight);
			const cached = metricsCache.get(key);
			if (cached) return cached;
			let metrics = FALLBACK_METRICS;
			try {
				context.font = fontSpec(family, weight, METRICS_PROBE_PX);
				const probe = context.measureText("MgjÇÁ");
				const ascent =
					probe.fontBoundingBoxAscent > 0
						? probe.fontBoundingBoxAscent
						: probe.actualBoundingBoxAscent;
				const descent =
					probe.fontBoundingBoxDescent > 0
						? probe.fontBoundingBoxDescent
						: probe.actualBoundingBoxDescent;
				if (Number.isFinite(ascent) && Number.isFinite(descent)) {
					metrics = {
						ascent: Math.max(0, ascent) / METRICS_PROBE_PX,
						descent: Math.max(0, descent) / METRICS_PROBE_PX,
					};
				}
			} catch {
				// Mantém as métricas de fallback.
			}
			metricsCache.set(key, metrics);
			return metrics;
		};
		return withMetrics((text, family, weight, sizePt) => {
			if (!text) return 0;
			context.font = fontSpec(family, weight, sizePt * PT_TO_PX);
			try {
				return context.measureText(text).width / PT_TO_PX || 0;
			} catch {
				return text.length * sizePt * 0.5;
			}
		}, metricsFor);
	}
	if (embedded.size === 0) {
		throw new Error("Nenhuma fonte pôde ser carregada para a prévia.");
	}
	const fontFor = (family: string, weight: number) =>
		embedded.get(keyOf(family, resolveCatalogWeight(family, weight))) ??
		embedded.get(keyOf(family, 400)) ??
		embedded.get(keyOf("Poppins", 400));
	return withMetrics(
		(text, family, weight, sizePt) => {
			const font = fontFor(family, weight);
			if (!font) {
				// Aproximação conservadora: o texto continua visível e o ajuste
				// de largura segue funcionando mesmo sem a métrica exata.
				return text.length * sizePt * 0.55;
			}
			return font.widthOfTextAtSize(text, sizePt);
		},
		(family, weight) => metricsFromDescriptor(fontFor(family, weight)),
	);
}

/**
 * Pesos necessários para um conjunto de elementos de texto.
 *
 * Lista as faces que o texto usa (inclusive as dos trechos com `{600}`) e
 * SEMPRE o degrau de ênfase do bloco: o editor aplica negrito antes de o texto
 * salvo conter `**`, e sem essa face registrada o trecho muda no seletor e não
 * muda no desenho — o navegador cai na face mais próxima.
 */
export function fontRequirementsForWeights(
	entries: readonly { family: string; weight: number; text?: string }[],
): FontRequirement[] {
	const set = new Map<string, FontRequirement>();
	for (const entry of entries) {
		const family = entry.family?.trim() || "Poppins";
		const weights = new Set([
			...(entry.text ? collectTextWeights(entry.text, entry.weight) : []),
			entry.weight,
			resolveRunWeight({ bold: true }, entry.weight),
		]);
		for (const weight of weights) {
			const face = resolveCatalogWeight(family, weight);
			set.set(keyOf(family, face), { family, weight: face });
		}
	}
	return [...set.values()];
}

export function useCertificateMeasure(
	requirements: readonly FontRequirement[],
): {
	measure: CertificateMeasure | null;
	error: string | null;
} {
	const signature = useMemo(
		() =>
			requirements
				.map((requirement) =>
					keyOf(requirement.family, requirement.weight),
				)
				.sort()
				.join("|"),
		[requirements],
	);
	const [state, setState] = useState<{
		signature: string;
		measure: CertificateMeasure | null;
		error: string | null;
	}>({ signature: "", measure: null, error: null });

	useEffect(() => {
		let active = true;
		void loadCertificateMeasure(requirements)
			.then((measure) => {
				if (active) setState({ signature, measure, error: null });
			})
			.catch((error: unknown) => {
				if (active) {
					setState({
						signature,
						measure: null,
						error:
							error instanceof Error
								? error.message
								: "Falha ao carregar fontes.",
					});
				}
			});
		return () => {
			active = false;
		};
		// requirements is represented by the stable signature.
		// oxlint-disable-next-line react-hooks/exhaustive-deps
	}, [signature]);

	return {
		measure: state.signature === signature ? state.measure : null,
		error: state.signature === signature ? state.error : null,
	};
}
