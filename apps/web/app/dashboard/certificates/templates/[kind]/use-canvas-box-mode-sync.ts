"use client";

import { useEffect, useRef, type RefObject } from "react";

import {
	collectTextWeights,
	estimateFontSizeForBox,
	layoutCertificateText,
} from "@verific/api/certificates/text-layout";
import type {
	CertificateTemplateElement,
	CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";

import {
	CERT_PAGE_HEIGHT_PT as PAGE_HEIGHT_PT,
	CERT_PAGE_WIDTH_PT as PAGE_WIDTH_PT,
	elementRawText,
} from "@/lib/certificates/canvas-geometry";
import {
	resolveCatalogWeight,
	type CertificateMeasure,
} from "@/lib/certificates/text-measure";

import { resolvePreviewText } from "./canvas-text";

/**
 * Sincroniza os elementos no modo "escalar com a caixa":
 * - ao entrar no modo, calcula a fonte que cabe na caixa;
 * - quando a fonte muda pelo painel, redimensiona a caixa para o bloco.
 * Redimensionamentos pelo canvas já atualizam os dois e são ignorados.
 */
export function useCanvasBoxModeSync({
	elements,
	measure,
	onPatch,
	skipBoxResizeRef,
}: {
	elements: readonly CertificateTemplateElement[];
	measure: CertificateMeasure | null;
	onPatch: (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory?: boolean,
	) => void;
	skipBoxResizeRef: RefObject<Set<string>>;
}) {
	const boxModeRef = useRef<Map<string, string>>(new Map());
	const fontSizeRef = useRef<Map<string, number>>(new Map());
	const onPatchRef = useRef(onPatch);

	useEffect(() => {
		onPatchRef.current = onPatch;
	});

	useEffect(() => {
		if (!measure) return;
		const updates: {
			id: string;
			size?: number;
			h?: number;
			y?: number;
		}[] = [];
		for (const element of elements) {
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
				const text = resolvePreviewText(elementRawText(element));
				// Envelope das faces que o texto usa (inclusive `{600}`): é o
				// mesmo cálculo do `TextBlock`, senão a caixa se ajusta por uma
				// tinta que o desenho não tem.
				const faces = collectTextWeights(text, weight).map((value) =>
					resolveCatalogWeight(family, value),
				);
				const envelope = faces.reduce(
					(current, face) => {
						const metrics = measure.metrics(family, face);
						return {
							ascent: Math.max(current.ascent, metrics.ascent),
							descent: Math.max(current.descent, metrics.descent),
						};
					},
					{ ascent: 0, descent: 0 },
				);
				const { ascent, descent } = envelope;
				const measureFor = (
					value: string,
					runWeight: number,
					size: number,
				) =>
					measure(
						value,
						family,
						resolveCatalogWeight(family, runWeight),
						size,
					);

				if (previousMode !== "scale") {
					const size = estimateFontSizeForBox({
						text,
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
						text,
						weight,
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
			onPatchRef.current((draft) => {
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
	}, [elements, measure, skipBoxResizeRef]);
}
