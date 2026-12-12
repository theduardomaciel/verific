import { PDF, measureText, rgb } from "@libpdf/core";
import sharp from "sharp";

import {
	FontLoader,
	createMemoryFontStore,
	createStaticTtfFetcher,
	encodeQrModules,
	mmToPt,
} from "@verific/document-editor";
import { DEFAULT_CERTIFICATE_ROLE_MAP } from "@verific/drizzle/certificate-settings";
import {
	DEFAULT_VERIFICATION_MESSAGE,
	parseCertificateTemplateLayout,
	type CertificateSnapshot,
	type CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

import { groupCertificateCode } from "./codes";
import {
	formatDateRange,
	formatDateRangePhrase,
	formatWorkloadMinutes,
} from "./format";
import {
	CERTIFICATE_FALLBACK_ASCENT,
	CERTIFICATE_FALLBACK_DESCENT,
	layoutCertificateText,
} from "./text-layout";

const loader = new FontLoader(
	createMemoryFontStore(),
	createStaticTtfFetcher(),
);

function hexToRgb(hex: string) {
	return rgb(
		Number.parseInt(hex.slice(1, 3), 16) / 255,
		Number.parseInt(hex.slice(3, 5), 16) / 255,
		Number.parseInt(hex.slice(5, 7), 16) / 255,
	);
}

interface PdfMeasureFont {
	widthOfTextAtSize(text: string, size: number): number;
	descriptor?: { ascent: number; descent: number } | null;
}

/**
 * Métricas verticais do descriptor do PDF (normalizado para 1000 unidades
 * por em). O fallback reproduz o comportamento antigo quando a fonte não
 * expõe o descriptor.
 */
function verticalMetrics(font: PdfMeasureFont): {
	ascent: number;
	descent: number;
} {
	const descriptor = font.descriptor;
	if (!descriptor) {
		return {
			ascent: CERTIFICATE_FALLBACK_ASCENT,
			descent: CERTIFICATE_FALLBACK_DESCENT,
		};
	}
	const ascent = descriptor.ascent / 1000;
	const descent = -descriptor.descent / 1000;
	if (
		!Number.isFinite(ascent) ||
		!Number.isFinite(descent) ||
		ascent <= 0 ||
		descent < 0
	) {
		return {
			ascent: CERTIFICATE_FALLBACK_ASCENT,
			descent: CERTIFICATE_FALLBACK_DESCENT,
		};
	}
	return { ascent, descent };
}

async function drawRichTextBlock(
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	input: {
		text: string;
		rect: { x: number; y: number; width: number; height: number };
		size: number;
		minSize: number;
		maxLines: number | null;
		lineHeight?: number;
		overflow?: "ellipsis" | "shrink";
		boxMode?: "fit" | "scale";
		color: string;
		align: "left" | "center" | "right";
		anchor: "top" | "bottom";
		family: string;
		weight: number;
		getFont: (
			family: string,
			weight: number,
			style?: "normal" | "italic",
		) => Promise<
			Awaited<ReturnType<ReturnType<typeof PDF.create>["embedFont"]>>
		>;
	},
) {
	const family = input.family.trim() || "Poppins";
	const normalFont = await input.getFont(family, input.weight);
	const boldFont = await input.getFont(
		family,
		Math.max(700, Math.min(900, input.weight + 300)),
	);
	const boldWeight = Math.max(700, Math.min(900, input.weight + 300));
	const wantsItalic = input.text.includes("^^");
	const italicFont = wantsItalic
		? await input
				.getFont(family, input.weight, "italic")
				.catch(() => normalFont)
		: normalFont;
	const boldItalicFont = wantsItalic
		? await input
				.getFont(family, boldWeight, "italic")
				.catch(() => boldFont)
		: boldFont;
	const fontFor = (bold: boolean, italic: boolean) =>
		italic
			? bold
				? boldItalicFont
				: italicFont
			: bold
				? boldFont
				: normalFont;
	const measure = (text: string, bold: boolean, size: number) =>
		measureText(text, bold ? boldFont : normalFont, size);
	const normalMetrics = verticalMetrics(
		normalFont as unknown as PdfMeasureFont,
	);
	const boldMetrics = verticalMetrics(boldFont as unknown as PdfMeasureFont);
	const metrics = {
		ascent: Math.max(normalMetrics.ascent, boldMetrics.ascent),
		descent: Math.max(normalMetrics.descent, boldMetrics.descent),
	};
	const fitted = layoutCertificateText({
		text: input.text,
		size:
			input.boxMode === "scale"
				? input.size
				: Math.max(input.minSize, input.size),
		minSize: input.boxMode === "scale" ? input.size : input.minSize,
		maxWidth: input.rect.width,
		maxHeight: input.rect.height,
		maxLines: input.boxMode === "scale" ? null : input.maxLines,
		lineHeight: input.lineHeight,
		ascent: metrics.ascent,
		descent: metrics.descent,
		overflow: input.overflow,
		measure,
	});
	const lineHeight = fitted.size * fitted.lineHeight;
	// No PDF o eixo Y cresce para cima e `rect.y` é a base da caixa. A
	// primeira linha (mais alta) começa em `top - ascent`; no anchor
	// "bottom" a última linha fica com a descendente encostada na base.
	const firstBaseline =
		input.anchor === "bottom"
			? input.rect.y +
				metrics.descent * fitted.size +
				Math.max(0, fitted.lines.length - 1) * lineHeight
			: input.rect.y + input.rect.height - metrics.ascent * fitted.size;

	fitted.lines.forEach((line, index) => {
		const lineWidth = line.runs.reduce(
			(total, run) => total + run.width,
			0,
		);
		let x =
			input.rect.x +
			(input.align === "center"
				? Math.max(0, (input.rect.width - lineWidth) / 2)
				: input.align === "right"
					? Math.max(0, input.rect.width - lineWidth)
					: 0);
		const y = firstBaseline - index * lineHeight;
		const color = hexToRgb(input.color);
		const decorationHeight = Math.max(0.4, fitted.size * 0.05);
		for (const run of line.runs) {
			const runX = x;
			page.drawText(run.text, {
				x,
				y,
				size: fitted.size,
				font: fontFor(run.bold, Boolean(run.italic)),
				color,
			});
			if (run.underline) {
				page.drawRectangle({
					x: runX,
					y: y - fitted.size * 0.12,
					width: run.width,
					height: decorationHeight,
					color,
				});
			}
			if (run.strike) {
				page.drawRectangle({
					x: runX,
					y: y + fitted.size * 0.28,
					width: run.width,
					height: decorationHeight,
					color,
				});
			}
			x += run.width;
		}
	});
}

function activityTypeGender(snapshot: CertificateSnapshot): "m" | "f" {
	const type = snapshot.activities[0]?.type;
	// O certificado de recepção carrega um tipo sintético ("reception") que não
	// está no mapa de papéis, e um modelo publicado pode usar `{{activity_type}}`
	// em qualquer lugar. Tipo desconhecido cai no masculino em vez de derrubar
	// a renderização de um PDF já emitido.
	if (!type || !(type in DEFAULT_CERTIFICATE_ROLE_MAP)) return "m";
	return DEFAULT_CERTIFICATE_ROLE_MAP[
		type as keyof typeof DEFAULT_CERTIFICATE_ROLE_MAP
	].gender;
}

export function resolveCertificatePlaceholders(
	text: string,
	input: {
		snapshot: CertificateSnapshot;
		code: string;
		verificationUrl: string;
		issuedAt: Date | string;
	},
): string {
	const { snapshot } = input;
	const gender = activityTypeGender(snapshot);
	const activitiesJoined = snapshot.activities
		.map((activity) => activity.title)
		.join(", ");
	const activitiesValue =
		activitiesJoined.length > 0 && activitiesJoined.length <= 80
			? activitiesJoined
			: `${snapshot.activities.length} atividades`;
	const verificationBaseUrl = input.verificationUrl.endsWith(`/${input.code}`)
		? input.verificationUrl.slice(0, -(input.code.length + 1))
		: input.verificationUrl;
	const values: Record<string, string> = {
		participant_name: snapshot.holderName,
		holder_name: snapshot.holderName,
		event_name: snapshot.event.name,
		institution: snapshot.event.institution,
		edition: snapshot.event.edition ?? "",
		acronym: snapshot.event.acronym ?? "",
		modality: snapshot.event.modality,
		workload: formatWorkloadMinutes(snapshot.workloadMinutes),
		code: groupCertificateCode(input.code),
		verification_url: verificationBaseUrl,
		issue_date: formatInstant(input.issuedAt, DEFAULT_TIME_ZONE, {
			day: "2-digit",
			month: "long",
			year: "numeric",
		}),
		date_range: formatDateRangePhrase(
			snapshot.event.startDate,
			snapshot.event.endDate,
			DEFAULT_TIME_ZONE,
		),
		activity_title: snapshot.activities[0]?.title ?? "",
		activity_type: snapshot.activities[0]?.type ?? "",
		activity_date: snapshot.activities[0]
			? formatDateRange(
					snapshot.activities[0].dateStart,
					snapshot.activities[0].dateEnd,
					DEFAULT_TIME_ZONE,
				)
			: "",
		role: snapshot.roleLabel,
		role_label: snapshot.roleLabel,
		activities: activitiesValue,
		do_da: gender === "f" ? "da" : "do",
		no_na: gender === "f" ? "na" : "no",
		realizado: gender === "f" ? "realizada" : "realizado",
	};
	for (const [key, field] of Object.entries(snapshot.formFields)) {
		const normalized = key.toLowerCase();
		values[normalized] = field.value;
		values[`form:${normalized}`] = field.value;
	}

	return text
		.split("\n")
		.map((line) =>
			line
				.replace(/[\t\f\v ]+/g, " ")
				.replace(
					/\{\{\s*([a-z0-9_:]+)\s*\}\}/gi,
					(_match, key: string) => values[key.toLowerCase()] ?? "",
				)
				.trim(),
		)
		.join("\n")
		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

function elementText(
	element: CertificateTemplateLayout["elements"][number],
	input: {
		snapshot: CertificateSnapshot;
		code: string;
		verificationUrl: string;
		issuedAt: Date | string;
	},
): string {
	const raw =
		element.type === "dynamic_field"
			? `{{${element.field ?? ""}}}`
			: element.type === "verification"
				? element.message?.trim() || DEFAULT_VERIFICATION_MESSAGE
				: element.type === "verification_code"
					? "{{code}}"
					: element.content;
	return resolveCertificatePlaceholders(raw, input);
}

function linkRects(
	pageWidthPt: number,
	pageHeightPt: number,
	element: CertificateTemplateLayout["elements"][number],
) {
	return {
		x: element.x * pageWidthPt,
		y: pageHeightPt - (element.y + element.h) * pageHeightPt,
		width: element.w * pageWidthPt,
		height: element.h * pageHeightPt,
	};
}

async function drawBackground(
	pdf: ReturnType<typeof PDF.create>,
	layout: CertificateTemplateLayout,
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	pageWidthPt: number,
	pageHeightPt: number,
) {
	if (!layout.artworkUrl) return;
	try {
		const response = await fetch(layout.artworkUrl);
		if (!response.ok) return;
		const bytes = new Uint8Array(await response.arrayBuffer());
		const type = response.headers.get("content-type") ?? "";
		const image =
			type.includes("jpeg") || type.includes("jpg")
				? pdf.embedJpeg(bytes)
				: pdf.embedPng(bytes);
		page.drawImage(image, {
			x: 0,
			y: 0,
			width: pageWidthPt,
			height: pageHeightPt,
		});
	} catch {
		// Arte indisponível não impede o restante do certificado de renderizar.
	}
}

/**
 * Medidor de pr�-voo: embute os mesmos TTFs que o PDF usa e mede com a
 * mesma API (`widthOfTextAtSize`). Assim o aviso de estouro na emiss�o
 * corresponde ao PDF final, sem aproxima��es.
 */
const measureDocument = PDF.create();
const measureFonts = new Map<string, PdfMeasureFont>();

async function getMeasureFont(family: string, weight: number) {
	const key = `${family.toLowerCase()}@${weight}`;
	const cached = measureFonts.get(key);
	if (cached) return cached;
	const bytes = await loader.getFontBytes(family, weight);
	const font = (await measureDocument.embedFont(
		bytes,
	)) as unknown as PdfMeasureFont;
	measureFonts.set(key, font);
	return font;
}

async function measureBlock(input: {
	text: string;
	family: string;
	weight: number;
	size: number;
	minSize: number;
	maxWidth: number;
	maxHeight: number;
	maxLines: number | null;
	lineHeight?: number;
	overflow?: "ellipsis" | "shrink";
	boxMode?: "fit" | "scale";
}): Promise<boolean> {
	const family = input.family.trim() || "Poppins";
	const normal = await getMeasureFont(family, input.weight);
	const bold = await getMeasureFont(
		family,
		Math.max(700, Math.min(900, input.weight + 300)),
	);
	const normalMetrics = verticalMetrics(normal);
	const boldMetrics = verticalMetrics(bold);
	const fitted = layoutCertificateText({
		text: input.text,
		size:
			input.boxMode === "scale"
				? input.size
				: Math.max(input.minSize, input.size),
		minSize: input.boxMode === "scale" ? input.size : input.minSize,
		maxWidth: input.maxWidth,
		maxHeight: input.maxHeight,
		maxLines: input.boxMode === "scale" ? null : input.maxLines,
		lineHeight: input.lineHeight,
		ascent: Math.max(normalMetrics.ascent, boldMetrics.ascent),
		descent: Math.max(normalMetrics.descent, boldMetrics.descent),
		overflow: input.overflow,
		measure: (text, isBold, size) =>
			(isBold ? bold : normal).widthOfTextAtSize(text, size),
	});
	return fitted.truncated;
}

/**
 * Pre-flight: indica quais elementos estouram mesmo no tamanho m�nimo.
 * Inclui o bloco de verifica��o, que tem uma �rea reservada para a
 * mensagem e o c�digo.
 */
export async function preflightCertificateLayout(input: {
	layout: unknown;
	snapshot: CertificateSnapshot;
	code: string;
	verificationUrl: string;
	issuedAt: Date | string;
}): Promise<{ elementId: string; truncated: boolean }[]> {
	const layout = parseCertificateTemplateLayout(input.layout);
	const results: { elementId: string; truncated: boolean }[] = [];

	const isLandscape = layout.page.orientation === "landscape";
	const pageWidthPt = mmToPt(isLandscape ? 297 : 210);
	const pageHeightPt = mmToPt(isLandscape ? 210 : 297);

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (element.type === "image" || element.type === "signature") {
			results.push({ elementId: element.id, truncated: false });
			continue;
		}
		try {
			if (element.type === "verification") {
				const rect = linkRects(pageWidthPt, pageHeightPt, element);
				const showQr = element.showQr ?? true;
				const qrSizePt = mmToPt(element.qrSizeMm ?? 15);
				const messageWidth = showQr
					? Math.max(0, rect.width - qrSizePt - mmToPt(2))
					: rect.width;
				const size = Math.max(7, element.fontSizePt);
				const message = resolveCertificatePlaceholders(
					element.message?.trim() || DEFAULT_VERIFICATION_MESSAGE,
					input,
				);
				const truncated = message
					? await measureBlock({
							text: message,
							family: element.family,
							weight: element.weight,
							size,
							minSize: 7,
							maxWidth: messageWidth,
							maxHeight: Math.max(0, rect.height - size * 1.8),
							maxLines: element.maxLines,
							lineHeight: element.lineHeight,
							overflow: element.overflow,
							boxMode: element.boxMode,
						})
					: false;
				results.push({ elementId: element.id, truncated });
				continue;
			}

			const text = resolveCertificatePlaceholders(
				element.type === "dynamic_field"
					? `{{${element.field ?? ""}}}`
					: element.type === "verification_code"
						? "{{code}}"
						: element.content,
				input,
			);
			if (!text) {
				results.push({ elementId: element.id, truncated: false });
				continue;
			}
			const truncated = await measureBlock({
				text,
				family: element.family,
				weight: element.weight,
				size: element.fontSizePt,
				minSize: element.minFontSizePt,
				maxWidth: element.w * pageWidthPt,
				maxHeight: element.h * pageHeightPt,
				maxLines: element.maxLines,
				lineHeight: element.lineHeight,
				overflow: element.overflow,
				boxMode: element.boxMode,
			});
			results.push({ elementId: element.id, truncated });
		} catch {
			results.push({ elementId: element.id, truncated: false });
		}
	}

	return results;
}

/**
 * Assinatura pronta para desenhar.
 *
 * `signedAt` e `authMethodLabel` só existem quando a assinatura foi coletada
 * pelo link: é isso que autoriza o certificado a dizer "assinado
 * eletronicamente". Um PNG que a organização subiu não tem esses campos e não
 * imprime a linha — a distinção é o motivo da funcionalidade existir.
 */
export interface ResolvedSignatureArt {
	imageUrl: string;
	name: string;
	title: string | null;
	signedAt: Date | null;
	authMethodLabel: string | null;
}

/** Instante da assinatura no fuso do evento, para imprimir no bloco. */
function formatSignatureInstant(value: Date | string): string {
	const date = value instanceof Date ? value : new Date(value);
	if (Number.isNaN(date.getTime())) return "";
	return formatInstant(date, DEFAULT_TIME_ZONE, {
		day: "2-digit",
		month: "2-digit",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
	});
}

/**
 * Inverte o traço de uma imagem preservando a transparência.
 *
 * `negate({ alpha: false })` troca a cor e mantém o canal alfa — exatamente o
 * que uma assinatura preta em PNG transparente precisa para aparecer sobre
 * fundo escuro. O resultado sai sempre em PNG: inverter um JPEG transformaria
 * o branco do papel num retângulo preto sólido, e aqui o alvo é traço, não
 * fotografia.
 */
export async function invertArtBytes(bytes: Uint8Array): Promise<Uint8Array> {
	const inverted = await sharp(Buffer.from(bytes), { failOn: "error" })
		.negate({ alpha: false })
		.png()
		.toBuffer();
	return new Uint8Array(inverted);
}

/**
 * Baixa e desenha uma imagem numa caixa em pontos (origem no canto inferior
 * esquerdo, o do PDF). Falha em silêncio: imagem é opcional no layout, e um
 * objeto de storage fora do ar não pode impedir a emissão de um certificado.
 */
async function drawImageAt(
	pdf: ReturnType<typeof PDF.create>,
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	url: string,
	box: { x: number; y: number; width: number; height: number },
	options?: { tone?: "normal" | "invert" },
) {
	try {
		const response = await fetch(url);
		if (!response.ok) return;
		const bytes = new Uint8Array(await response.arrayBuffer());
		const type = response.headers.get("content-type") ?? "";
		const image =
			options?.tone === "invert"
				? pdf.embedPng(await invertArtBytes(bytes))
				: type.includes("jpeg") || type.includes("jpg")
					? pdf.embedJpeg(bytes)
					: pdf.embedPng(bytes);
		page.drawImage(image, box);
	} catch {
		// Imagem opcional.
	}
}

/**
 * Renderer puro: layout + snapshot + fontes → bytes do PDF.
 * Não lê banco, storage ou env; o chamador injeta a URL pública.
 */
export async function renderCertificatePdf(input: {
	layout: unknown;
	snapshot: CertificateSnapshot;
	code: string;
	verificationUrl: string;
	issuedAt: Date | string;
	/**
	 * Assinaturas resolvidas por id, injetadas pelo chamador.
	 *
	 * O renderer continua puro: não lê banco nem assina URL. Quem chama
	 * (`certificate-pdf.ts`) resolve a linha de `event_signatures`, a origem
	 * (painel ou link) e a URL — assinada, quando o objeto é privado.
	 */
	signatures?: Map<string, ResolvedSignatureArt>;
}): Promise<Uint8Array> {
	const layout = parseCertificateTemplateLayout(input.layout);
	const pdf = PDF.create();
	pdf.setTitle(`Certificado — ${input.snapshot.event.name}`);

	const isLandscape = layout.page.orientation === "landscape";
	const pageWidthPt = mmToPt(isLandscape ? 297 : 210);
	const pageHeightPt = mmToPt(isLandscape ? 210 : 297);
	const page = pdf.addPage({ width: pageWidthPt, height: pageHeightPt });

	await drawBackground(pdf, layout, page, pageWidthPt, pageHeightPt);

	const fontCache = new Map<
		string,
		Awaited<ReturnType<typeof pdf.embedFont>>
	>();
	const getFont = async (
		family: string,
		weight: number,
		style: "normal" | "italic" = "normal",
	) => {
		const key = `${family}@${weight}@${style}`;
		const cached = fontCache.get(key);
		if (cached) return cached;
		const bytes = await loader.getFontBytes(family, weight, style);
		const font = await pdf.embedFont(bytes);
		fontCache.set(key, font);
		return font;
	};

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (element.type === "image" && element.imageUrl) {
			await drawImageAt(
				pdf,
				page,
				element.imageUrl,
				linkRects(pageWidthPt, pageHeightPt, element),
				{ tone: element.tone },
			);
			continue;
		}

		if (element.type === "signature") {
			const art = input.signatures?.get(element.signatureId ?? "");
			if (!art) continue;
			const rect = linkRects(pageWidthPt, pageHeightPt, element);

			// O que o bloco imprime. A linha "assinado eletronicamente" só
			// aparece quando houve coleta por link: `signedAt` nulo significa
			// PNG subido pelo painel, e aí não houve assinatura nenhuma.
			const caption: string[] = [];
			if (element.showSignerName !== false) caption.push(art.name);
			if (element.showSignerTitle !== false && art.title) {
				caption.push(art.title);
			}
			if (element.showSignerTimestamp !== false && art.signedAt) {
				caption.push(
					`Assinado eletronicamente em ${formatSignatureInstant(art.signedAt)}`,
				);
			}
			if (element.showSignerEvidence !== false && art.authMethodLabel) {
				caption.push(
					`${art.authMethodLabel} · verificável em ${input.verificationUrl}`,
				);
			}

			const captionHeight = caption.length > 0 ? rect.height * 0.42 : 0;
			const imageHeight = rect.height - captionHeight;
			await drawImageAt(
				pdf,
				page,
				art.imageUrl,
				{
					x: rect.x,
					y: rect.y + captionHeight,
					width: rect.width,
					height: imageHeight,
				},
				{ tone: element.tone },
			);

			if (caption.length > 0) {
				await drawRichTextBlock(page, {
					text: caption.join("\n"),
					rect: {
						x: rect.x,
						y: rect.y,
						width: rect.width,
						height: captionHeight,
					},
					size: Math.min(element.fontSizePt, 11),
					minSize: 5,
					maxLines: null,
					lineHeight: 1.25,
					overflow: "shrink",
					boxMode: "fit",
					color: element.color,
					align: element.align,
					anchor: "bottom",
					family: element.family,
					weight: element.weight,
					getFont,
				});
			}
			continue;
		}

		if (element.type === "verification") {
			const rect = linkRects(pageWidthPt, pageHeightPt, element);
			const showQr = element.showQr ?? true;
			const qrSizePt = mmToPt(element.qrSizeMm ?? 15);
			const corner = element.qrCorner ?? "bottom-right";
			const qrX =
				corner === "bottom-left" || corner === "top-left"
					? rect.x
					: rect.x + rect.width - qrSizePt;
			const qrY =
				corner === "top-right" || corner === "top-left"
					? rect.y + rect.height - qrSizePt
					: rect.y;
			const messageWidth = showQr
				? Math.max(0, rect.width - qrSizePt - mmToPt(2))
				: rect.width;
			const qrOnLeft = corner === "bottom-left" || corner === "top-left";
			const messageX = qrOnLeft
				? rect.x + (showQr ? qrSizePt + mmToPt(2) : 0)
				: rect.x;
			const font = await getFont(
				element.family.trim() || "Poppins",
				element.weight >= 600 ? 700 : 400,
			);
			const size = Math.max(7, element.fontSizePt);
			const message = elementText(element, input);
			if (message) {
				await drawRichTextBlock(page, {
					text: message,
					rect: {
						x: messageX,
						y: rect.y,
						width: messageWidth,
						height: Math.max(0, rect.height - size * 1.8),
					},
					size,
					minSize: 7,
					maxLines: element.maxLines,
					lineHeight: element.lineHeight,
					overflow: element.overflow,
					boxMode: element.boxMode,
					color: element.color,
					align: element.align,
					anchor: "top",
					family: element.family,
					weight: element.weight,
					getFont,
				});
			}
			if (element.showCode ?? true) {
				page.drawText(groupCertificateCode(input.code), {
					x: messageX,
					y: rect.y + size * 0.4,
					size,
					font,
					color: hexToRgb(element.color),
					maxWidth: messageWidth,
					alignment: element.align,
				});
			}
			if (showQr) {
				const modules = encodeQrModules(input.verificationUrl);
				const total = modules.length + 8;
				const cell = qrSizePt / total;
				page.drawRectangle({
					x: qrX,
					y: qrY,
					width: qrSizePt,
					height: qrSizePt,
					color: rgb(1, 1, 1),
				});
				for (let row = 0; row < modules.length; row++) {
					for (let col = 0; col < modules.length; col++) {
						if (!modules[row]?.[col]) continue;
						page.drawRectangle({
							x: qrX + (col + 4) * cell,
							y: qrY + (total - 1 - row - 4) * cell,
							width: cell,
							height: cell,
							color: rgb(0, 0, 0),
						});
					}
				}
				page.addLinkAnnotation({
					rect: {
						x: qrX,
						y: qrY,
						width: qrSizePt,
						height: qrSizePt,
					},
					uri: input.verificationUrl,
				});
			}
			page.addLinkAnnotation({
				rect,
				uri: input.verificationUrl,
			});
			continue;
		}

		if (element.type === "qr") {
			const rect = linkRects(pageWidthPt, pageHeightPt, element);
			const side = Math.min(rect.width, rect.height);
			const qrX = rect.x + (rect.width - side) / 2;
			const qrY = rect.y + (rect.height - side) / 2;
			const modules = encodeQrModules(input.verificationUrl);
			const total = modules.length + 8;
			const cell = side / total;
			page.drawRectangle({
				x: qrX,
				y: qrY,
				width: side,
				height: side,
				color: rgb(1, 1, 1),
			});
			for (let row = 0; row < modules.length; row++) {
				for (let col = 0; col < modules.length; col++) {
					if (!modules[row]?.[col]) continue;
					page.drawRectangle({
						x: qrX + (col + 4) * cell,
						y: qrY + (total - 1 - row - 4) * cell,
						width: cell,
						height: cell,
						color: rgb(0, 0, 0),
					});
				}
			}
			continue;
		}

		const text = elementText(element, input);
		if (!text) continue;
		const rect = linkRects(pageWidthPt, pageHeightPt, element);
		await drawRichTextBlock(page, {
			text,
			rect,
			size: element.fontSizePt,
			minSize: element.minFontSizePt,
			maxLines: element.maxLines,
			lineHeight: element.lineHeight,
			overflow: element.overflow,
			boxMode: element.boxMode,
			color: element.color,
			align: element.align,
			anchor: element.anchor,
			family: element.family,
			weight: element.weight,
			getFont,
		});
	}

	return (await pdf.save()) as unknown as Uint8Array;
}
