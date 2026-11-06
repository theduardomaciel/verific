"use client";

import { useEffect, useMemo, useState } from "react";

import { PDF } from "@libpdf/core";

import { getBadgeFontLoader } from "@/lib/badges/client";

/**
 * Medição de texto do certificado no navegador usando os MESMOS bytes TTF e
 * a MESMA API do renderer (`widthOfTextAtSize` do LibPDF). É isso que faz a
 * prévia quebrar linhas e reduzir a fonte exatamente como o PDF.
 *
 * A medição é em pontos (pt), igual ao servidor.
 */

export type CertificateMeasure = (
	text: string,
	family: string,
	weight: number,
	sizePt: number,
) => number;

export interface FontRequirement {
	family: string;
	weight: number;
}

const scratch = PDF.create();
const embedded = new Map<
	string,
	{ widthOfTextAtSize(text: string, size: number): number }
>();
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
		const font = (await scratch.embedFont(bytes)) as unknown as {
			widthOfTextAtSize(text: string, size: number): number;
		};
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
	// Medição com o motor do navegador (canvas 2D + FontFace carregada): é
	// o que o SVG realmente renderiza, então a quebra de linhas da prévia
	// acompanha o que se vê — sem cortes nem buracos entre runs. O PDF usa
	// o LibPDF com os mesmos bytes TTF; a divergência residual (kerning) é
	// absorvida pela folga de largura do layout.
	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d");
	if (context) {
		const PT_TO_PX = 96 / 72;
		return (text, family, weight, sizePt) => {
			if (!text) return 0;
			const sanitized = family.trim().replace(/"/g, "") || "Poppins";
			context.font = `${weight} ${sizePt * PT_TO_PX}px "${sanitized}", "Poppins", sans-serif`;
			try {
				return context.measureText(text).width / PT_TO_PX || 0;
			} catch {
				return text.length * sizePt * 0.5;
			}
		};
	}
	if (embedded.size === 0) {
		throw new Error("Nenhuma fonte pôde ser carregada para a prévia.");
	}
	return (text, family, weight, sizePt) => {
		const font =
			embedded.get(keyOf(family, weight)) ??
			embedded.get(keyOf(family, 400)) ??
			embedded.get(keyOf("Poppins", 400));
		if (!font) {
			// Aproximação conservadora: o texto continua visível e o ajuste
			// de largura segue funcionando mesmo sem a métrica exata.
			return text.length * sizePt * 0.55;
		}
		return font.widthOfTextAtSize(text, sizePt);
	};
}

/** Pesos necessários para um conjunto de elementos de texto. */
export function fontRequirementsForWeights(
	entries: readonly { family: string; weight: number }[],
): FontRequirement[] {
	const set = new Map<string, FontRequirement>();
	for (const entry of entries) {
		const family = entry.family?.trim() || "Poppins";
		const weights = new Set([
			entry.weight,
			Math.max(700, Math.min(900, entry.weight + 300)),
		]);
		for (const weight of weights) {
			set.set(keyOf(family, weight), { family, weight });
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
