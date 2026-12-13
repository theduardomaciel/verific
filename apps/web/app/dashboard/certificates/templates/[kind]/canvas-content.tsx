"use client";

import { memo, useMemo, type ReactNode } from "react";

import type {
	CertificateArtFit,
	CertificateTemplateElement,
} from "@verific/drizzle/certificate-template";

import {
	CERT_ASPECT as ASPECT,
	CERT_CLIP_SAFETY,
	CERT_MM_TO_PT as MM_TO_PT,
	CERT_PAGE_HEIGHT_PT as PAGE_HEIGHT_PT,
	CERT_PAGE_WIDTH_PT as PAGE_WIDTH_PT,
	elementRawText,
	toViewUnits,
} from "@/lib/certificates/canvas-geometry";

import {
	QrPattern,
	resolvePreviewText,
	SAMPLE_URL,
	ScaledSvgText,
	TextBlock,
} from "./canvas-text";

import type { CertificateMeasure } from "@/lib/certificates/text-measure";

export const CanvasDefs = memo(function CanvasDefs({
	elements,
}: {
	elements: readonly CertificateTemplateElement[];
}) {
	return (
		<defs>
			{elements.map((element, index) => (
				<clipPath key={element.id} id={`cert-clip-${index}`}>
					<rect
						x={element.x - CERT_CLIP_SAFETY}
						y={toViewUnits(element.y) - CERT_CLIP_SAFETY}
						width={element.w + CERT_CLIP_SAFETY * 2}
						height={toViewUnits(element.h) + CERT_CLIP_SAFETY * 2}
					/>
				</clipPath>
			))}
		</defs>
	);
});

export const CanvasArtwork = memo(function CanvasArtwork({
	artworkUrl,
}: {
	artworkUrl: string;
}) {
	const isPdf = /\.pdf(?:[?#]|$)/i.test(artworkUrl);
	return (
		<>
			<rect x={0} y={0} width={1} height={1 / ASPECT} fill="#fff" />
			{artworkUrl && !isPdf ? (
				<image
					href={artworkUrl}
					x={0}
					y={0}
					width={1}
					height={1 / ASPECT}
					preserveAspectRatio="none"
				/>
			) : artworkUrl ? (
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
						Arte em PDF — use “Gerar amostra” para ver o resultado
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
		</>
	);
});

export const CanvasGrid = memo(function CanvasGrid({
	showGrid,
	gridStep,
	unit,
}: {
	showGrid: boolean;
	gridStep: number;
	unit: number;
}) {
	const lines = useMemo(() => {
		if (!showGrid || gridStep <= 0) return null;
		const next: ReactNode[] = [];
		for (let x = gridStep; x < 1; x += gridStep) {
			next.push(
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
		const height = 1 / ASPECT;
		for (let y = gridStep / ASPECT; y < height; y += gridStep / ASPECT) {
			next.push(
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
		return next;
	}, [showGrid, gridStep, unit]);

	return <g>{lines}</g>;
});

/**
 * Encaixe da arte, na linguagem do SVG.
 *
 * `meet` encaixa a arte inteira e `slice` cobre a caixa recortando o excedente —
 * as duas mantêm a proporção. É a mesma regra que o PDF aplica em `fitArtRect`,
 * então a prévia e o arquivo não divergem.
 */
const ART_PRESERVE_ASPECT: Record<CertificateArtFit, string> = {
	contain: "xMidYMid meet",
	cover: "xMidYMid slice",
	stretch: "none",
};

/** Conteúdo dos elementos: nunca intercepta ponteiro. */
export const CanvasContent = memo(function CanvasContent({
	elements,
	measure,
	editingId,
	unit,
	signaturePreviews,
}: {
	elements: readonly CertificateTemplateElement[];
	measure: CertificateMeasure | null;
	editingId?: string | null;
	unit: number;
	signaturePreviews?: Map<string, CanvasSignaturePreview>;
}) {
	return (
		<g pointerEvents="none">
			{elements.map((element, index) => (
				<g key={element.id}>
					{elementContent(
						element,
						index,
						measure,
						editingId,
						unit,
						signaturePreviews,
					)}
				</g>
			))}
		</g>
	);
});

/**
 * O que a prévia do bloco `signature` precisa saber além do elemento.
 *
 * Nome e cargo vêm da biblioteca, e `remote` separa a assinatura coletada por
 * link do PNG que a organização subiu: só a primeira imprime método e instante,
 * porque a segunda não foi assinada, foi colada.
 */
export interface CanvasSignaturePreview {
	name: string;
	title: string | null;
	remote: boolean;
	/** URL assinada da arte, resolvida no servidor a cada leitura. */
	imageUrl: string | null;
}

/** Instante de amostra: o real só existe no certificado emitido. */
const SAMPLE_SIGNED_AT = "12/12/2026, 17:32";
const SAMPLE_SIGNED_METHOD = "Token por e-mail";

/**
 * Legenda que o bloco imprimiria, na ordem em que o PDF a escreve. Os
 * interruptores do painel valem aqui exatamente como valem no arquivo, senão a
 * prévia mostra espaço que a arte não vai ocupar.
 */
function signatureCaptionPreview(
	element: CertificateTemplateElement,
	preview: CanvasSignaturePreview | undefined,
): string {
	const lines: string[] = [];
	if (element.showSignerName !== false) {
		lines.push(preview?.name ?? "Nome do signatário");
	}
	const title = preview?.title?.trim();
	if (element.showSignerTitle !== false && title) lines.push(title);
	if (preview?.remote) {
		if (element.showSignerTimestamp !== false) {
			lines.push(`Assinado eletronicamente em ${SAMPLE_SIGNED_AT}`);
		}
		if (element.showSignerEvidence !== false) {
			lines.push(
				`${SAMPLE_SIGNED_METHOD} · verificável em ${SAMPLE_URL}`,
			);
		}
	}
	return lines.join("\n");
}

function elementContent(
	element: CertificateTemplateElement,
	index: number,
	measure: CertificateMeasure | null,
	editingId: string | null | undefined,
	unit: number,
	signaturePreviews?: Map<string, CanvasSignaturePreview>,
) {
	const box = {
		x: element.x,
		y: toViewUnits(element.y),
		w: element.w,
		h: toViewUnits(element.h),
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
				preserveAspectRatio={
					ART_PRESERVE_ASPECT[element.fit ?? "contain"]
				}
				// Espelha o `tone` do PDF: o mesmo controle que inverte a arte
				// no renderer precisa inverter aqui, senão o editor mostra um
				// contraste que o certificado não tem.
				style={
					element.tone === "invert"
						? { filter: "invert(1)" }
						: undefined
				}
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

	if (element.type === "signature") {
		const preview = signaturePreviews?.get(element.signatureId ?? "");
		const caption = signatureCaptionPreview(element, preview);
		if (!measure) return null;
		const art = preview?.imageUrl ?? null;
		// Com a arte resolvida, a prévia repete a divisão do PDF: 58% para a
		// imagem, 42% para a legenda. Sem ela, a caixa fica com o texto
		// inteiro (bloco recém-inserido, arte indisponível) e a marca de onde
		// a imagem entra.
		const captionHeight = art && caption ? box.h * 0.42 : 0;
		const imageHeight = box.h - captionHeight;

		return (
			<g clipPath={clip}>
				{art ? (
					<image
						href={art}
						x={box.x}
						y={box.y + captionHeight}
						width={box.w}
						height={imageHeight}
						preserveAspectRatio={
							ART_PRESERVE_ASPECT[element.fit ?? "contain"]
						}
						// Mesmo `tone` do PDF: o traço que o renderer inverte
						// precisa aparecer invertido aqui também.
						style={
							element.tone === "invert"
								? { filter: "invert(1)" }
								: undefined
						}
					/>
				) : caption ? null : (
					<>
						<rect
							x={box.x}
							y={box.y}
							width={box.w}
							height={box.h}
							fill="none"
							stroke="#94a3b8"
							strokeWidth={1.25 * unit}
							strokeDasharray={`${4 * unit} ${3 * unit}`}
						/>
						<ScaledSvgText
							x={box.x + box.w / 2}
							y={box.y + box.h / 2}
							textAnchor="middle"
							fontSize={0.02}
							fill="#64748b"
						>
							Assinatura
						</ScaledSvgText>
					</>
				)}
				{caption ? (
					<TextBlock
						element={{
							...element,
							fontSizePt: Math.min(element.fontSizePt, 11),
							minFontSizePt: 5,
							lineHeight: 1.25,
							// O PDF reduz a legenda até caber em vez de cortar.
							overflow: "shrink",
							maxLines: null,
						}}
						text={caption}
						measure={measure}
						box={{
							x: box.x,
							y: box.y + imageHeight,
							w: box.w,
							h: art ? captionHeight : box.h,
						}}
						maxWidthPt={box.w * PAGE_WIDTH_PT}
						maxHeightPt={
							(art ? captionHeight : box.h) * PAGE_WIDTH_PT
						}
						anchor={art ? "bottom" : "top"}
						pxUnit={unit}
					/>
				) : null}
			</g>
		);
	}

	if (element.type === "qr") {
		const side = Math.min(box.w, box.h);
		return (
			<g clipPath={clip}>
				<QrPattern
					x={box.x + (box.w - side) / 2}
					y={box.y + (box.h - side) / 2}
					size={side}
					payload={SAMPLE_URL}
				/>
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
					<ScaledSvgText
						x={codeAnchorX}
						y={codeY}
						textAnchor={
							element.align === "center"
								? "middle"
								: element.align === "right"
									? "end"
									: "start"
						}
						fontFamily={element.family || "Poppins"}
						fontWeight={element.weight >= 600 ? 700 : 400}
						fontSize={codeFontSize}
						fill={element.color}
					>
						ABCD-EFGH-JKLM
					</ScaledSvgText>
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
}
