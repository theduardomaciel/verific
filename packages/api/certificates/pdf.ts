import { PDF, measureText, ops, rgb } from "@libpdf/core";
import sharp from "sharp";

import {
	FontLoader,
	createMemoryFontStore,
	createStaticTtfFetcher,
	encodeQrModules,
	mmToPt,
	resolveFontWeight,
} from "@verific/document-editor";
import {
	DEFAULT_CERTIFICATE_ROLE_MAP,
	type ActivityCategory,
} from "@verific/drizzle/certificate-settings";
import {
	CERTIFICATE_RECEPTION_ACTIVITY_ID,
	DEFAULT_VERIFICATION_MESSAGE,
	parseCertificateTemplateLayout,
	type CertificateArtFit,
	type CertificateSnapshot,
	type CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";
import { activityCategoryLabels } from "@verific/drizzle/enum/category";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";
import { getFont as getCatalogFont } from "@verific/fonts/catalog";

import { formatCpf } from "../cpf";
import { removeArtBackground } from "./art-background";
import { groupCertificateCode } from "./codes";
import {
	formatDateRange,
	formatDateRangePhrase,
	formatWorkloadMinutes,
} from "./format";
import {
	CERTIFICATE_FALLBACK_ASCENT,
	CERTIFICATE_FALLBACK_DESCENT,
	collectTextWeights,
	layoutCertificateText,
} from "./text-layout";

const loader = new FontLoader(
	createMemoryFontStore(),
	createStaticTtfFetcher(),
);

/**
 * Peso que a família realmente tem, pela regra de correspondência do CSS
 * Fonts 4 (a mesma face que o navegador escolheria).
 *
 * O catálogo nem sempre tem todos os passos: pedir 500 a uma família que só
 * embarca 400 e 700 falhava o download e derrubava o PDF inteiro. Com o
 * encaixe, o pior caso é imprimir um degrau vizinho.
 */
function availableFace(family: string, requested: number): number {
	const entry = getCatalogFont(family);
	return resolveFontWeight(requested, entry?.weights ?? [400, 700]);
}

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
	const baseWeight = input.weight;
	const wantsItalic = input.text.includes("^^");
	type Face = Awaited<ReturnType<typeof input.getFont>>;
	// Uma face por peso usado no texto: o bloco pode ter 300, 700 e um trecho
	// em 500, e cada um imprime com o arquivo certo (ou o mais próximo que a
	// família tiver).
	const regular = new Map<number, Face>();
	const italics = new Map<number, Face>();
	for (const weight of collectTextWeights(input.text, baseWeight)) {
		const face = availableFace(family, weight);
		regular.set(
			weight,
			await input
				.getFont(family, face)
				.catch(async () => input.getFont(family, baseWeight)),
		);
		if (wantsItalic) {
			italics.set(
				weight,
				await input
					.getFont(family, face, "italic")
					.catch(() => regular.get(weight)!),
			);
		}
	}
	const baseFace = regular.get(baseWeight) ?? [...regular.values()][0]!;
	const faceFor = (weight: number, italic: boolean): Face =>
		(italic ? italics.get(weight) : regular.get(weight)) ?? baseFace;
	const measure = (text: string, weight: number, size: number) =>
		measureText(text, faceFor(weight, false), size);
	const metrics = { ascent: 0, descent: 0 };
	for (const face of new Set([...regular.values(), ...italics.values()])) {
		const faceMetrics = verticalMetrics(face as unknown as PdfMeasureFont);
		metrics.ascent = Math.max(metrics.ascent, faceMetrics.ascent);
		metrics.descent = Math.max(metrics.descent, faceMetrics.descent);
	}
	const fitted = layoutCertificateText({
		text: input.text,
		weight: baseWeight,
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
				font: faceFor(run.weight, Boolean(run.italic)),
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

/**
 * Rótulo impresso em `{{activity_type}}`.
 *
 * O snapshot guarda a chave do enum (`lecture`, `round-table`), que não é o que
 * se lê num certificado: o placeholder imprime a palavra em português. A
 * inicial fica minúscula porque o texto padrão o coloca depois de preposição
 * ("na palestra", "na mesa redonda"), mesmo registro de `{{role}}`. A recepção
 * não tem categoria — o documento cobre as horas no evento —, e `reception`
 * sozinho não quer dizer nada para quem lê.
 */
function activityTypeLabel(snapshot: CertificateSnapshot): string {
	const type = snapshot.activities[0]?.type;
	if (!type) return "";
	if (type === CERTIFICATE_RECEPTION_ACTIVITY_ID) return "evento";
	const label = activityCategoryLabels[type as ActivityCategory];
	if (!label) return "";
	return label.charAt(0).toLowerCase() + label.slice(1);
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
		activity_type: activityTypeLabel(snapshot),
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
	const font = measureDocument.embedFont(bytes) as unknown as PdfMeasureFont;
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
	const faces = new Map<string, PdfMeasureFont>();
	for (const weight of collectTextWeights(input.text, input.weight)) {
		faces.set(
			String(weight),
			await getMeasureFont(family, availableFace(family, weight)),
		);
	}
	const baseFace = faces.get(String(input.weight)) ?? [...faces.values()][0]!;
	const metrics = { ascent: 0, descent: 0 };
	for (const face of faces.values()) {
		const faceMetrics = verticalMetrics(face);
		metrics.ascent = Math.max(metrics.ascent, faceMetrics.ascent);
		metrics.descent = Math.max(metrics.descent, faceMetrics.descent);
	}
	const fitted = layoutCertificateText({
		text: input.text,
		weight: input.weight,
		size:
			input.boxMode === "scale"
				? input.size
				: Math.max(input.minSize, input.size),
		minSize: input.boxMode === "scale" ? input.size : input.minSize,
		maxWidth: input.maxWidth,
		maxHeight: input.maxHeight,
		maxLines: input.boxMode === "scale" ? null : input.maxLines,
		lineHeight: input.lineHeight,
		ascent: metrics.ascent,
		descent: metrics.descent,
		overflow: input.overflow,
		measure: (text, weight, size) =>
			(faces.get(String(weight)) ?? baseFace).widthOfTextAtSize(
				text,
				size,
			),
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
 * Caixa em que a arte é desenhada dentro do bloco.
 *
 * `contain` reduz até caber inteira, `cover` amplia até cobrir (quem desenha
 * recorta no bloco) e `stretch` devolve o bloco intacto. O encaixe é sempre
 * centralizado, que é o mesmo que o canvas faz com `preserveAspectRatio`.
 * Puro e exportado para teste: é a parte que decide a proporção impressa.
 */
export function fitArtRect(
	box: { x: number; y: number; width: number; height: number },
	natural: { width: number; height: number },
	fit: CertificateArtFit,
): { x: number; y: number; width: number; height: number } {
	if (fit === "stretch" || natural.width <= 0 || natural.height <= 0) {
		return box;
	}
	const scaleX = box.width / natural.width;
	const scaleY = box.height / natural.height;
	const scale =
		fit === "cover" ? Math.max(scaleX, scaleY) : Math.min(scaleX, scaleY);
	const width = natural.width * scale;
	const height = natural.height * scale;
	return {
		x: box.x + (box.width - width) / 2,
		y: box.y + (box.height - height) / 2,
		width,
		height,
	};
}

/**
 * Baixa e desenha uma imagem numa caixa em pontos (origem no canto inferior
 * esquerdo, o do PDF). Falha em silêncio: imagem é opcional no layout, e um
 * objeto de storage fora do ar não pode impedir a emissão de um certificado.
 *
 * `background: "clear"` é para a arte da assinatura: o fundo chapado do
 * arquivo (branco do papel, preto da foto) sai como transparência, então o
 * bloco não imprime uma caixa atrás do nome. É o mesmo desenho que a prévia do
 * editor mostra, porque as duas pontas chamam `removeArtBackground`.
 */
async function drawImageAt(
	pdf: ReturnType<typeof PDF.create>,
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	url: string,
	box: { x: number; y: number; width: number; height: number },
	options?: {
		tone?: "normal" | "invert";
		fit?: CertificateArtFit;
		background?: "keep" | "clear";
	},
) {
	const fit = options?.fit ?? "contain";
	let clipped = false;
	try {
		const response = await fetch(url);
		if (!response.ok) return;
		const bytes = new Uint8Array(await response.arrayBuffer());
		const type = response.headers.get("content-type") ?? "";
		const art =
			options?.background === "clear"
				? ((await removeArtBackground(bytes)) ?? bytes)
				: bytes;
		const image =
			options?.tone === "invert"
				? pdf.embedPng(await invertArtBytes(art))
				: art !== bytes
					? pdf.embedPng(art)
					: type.includes("jpeg") || type.includes("jpg")
						? pdf.embedJpeg(bytes)
						: pdf.embedPng(bytes);
		if (fit === "cover") {
			// A arte passa do bloco de propósito; o recorte é o que a mantém
			// dentro dele. Mesmo efeito do `preserveAspectRatio="… slice"` no
			// canvas.
			page.drawOperators([
				ops.pushGraphicsState(),
				ops.rectangle(box.x, box.y, box.width, box.height),
				ops.clip(),
				ops.endPath(),
			]);
			clipped = true;
		}
		page.drawImage(image, fitArtRect(box, image, fit));
	} catch {
		// Imagem opcional.
	} finally {
		if (clipped) page.drawOperators([ops.popGraphicsState()]);
	}
}

/**
 * Uma assinatura como a página de registro a imprime.
 *
 * Vem de `signature_requests` (identidade e instantes) e da cabeça da trilha
 * de evidências. O que é dado pessoal — e-mail, CPF, IP — só entra se a
 * organização habilitar: o PDF circula, e a trilha completa continua em
 * `/validar` de qualquer forma.
 */
export interface SignatureLogEntry {
	signerName: string;
	signerTitle: string | null;
	signerRole: string | null;
	email: string | null;
	cpf: string | null;
	ip: string | null;
	authMethodLabel: string | null;
	signedAt: Date | null;
	/** `hash` do último elo da trilha: o que o registro compromete. */
	evidenceHead: string | null;
	steps: Array<{ label: string; at: Date }>;
}

export interface SignatureLogOptions {
	showEmail: boolean;
	showCpf: boolean;
	showIp: boolean;
}

/**
 * Texto de uma entrada do registro. Puro e exportado para teste: é a parte
 * que decide o que aparece, e errar aqui significa imprimir CPF de quem não
 * autorizou.
 */
export function formatSignatureLogEntry(
	entry: SignatureLogEntry,
	options: SignatureLogOptions,
): {
	heading: string;
	details: string[];
	steps: string;
	chain: string | null;
} {
	const identity = [entry.signerTitle, entry.signerRole]
		.map((value) => value?.trim())
		.filter((value): value is string => Boolean(value));

	const details: string[] = [];
	if (identity.length > 0) details.push(identity.join(" · "));

	const signed = entry.signedAt
		? formatSignatureInstant(entry.signedAt)
		: null;
	const method = [
		entry.authMethodLabel,
		signed ? `assinou em ${signed}` : null,
	]
		.filter((value): value is string => Boolean(value))
		.join(" · ");
	if (method) details.push(method);

	const exposed: string[] = [];
	if (options.showEmail && entry.email) exposed.push(`e-mail ${entry.email}`);
	if (options.showCpf && entry.cpf)
		exposed.push(`CPF ${formatCpf(entry.cpf)}`);
	if (options.showIp && entry.ip) exposed.push(`IP ${entry.ip}`);
	if (exposed.length > 0) details.push(exposed.join(" · "));

	return {
		heading: entry.signerName,
		details,
		steps: entry.steps
			.map((step) => `${step.label}: ${formatSignatureInstant(step.at)}`)
			.join(" · "),
		chain: entry.evidenceHead
			? `Trilha de evidências (SHA-256): ${entry.evidenceHead}`
			: null,
	};
}

type PdfFont = Awaited<ReturnType<ReturnType<typeof PDF.create>["embedFont"]>>;

/**
 * Escreve um parágrafo com quebra de linha simples e devolve o `y` seguinte.
 *
 * O bloco de texto do layout (`drawRichTextBlock`) resolve caixa, negrito
 * inline e encolhimento; aqui não há caixa a respeitar — é um fluxo de cima
 * para baixo, e reaproveitar aquele código só traria opções que o registro não
 * usa.
 */
function drawLogParagraph(
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	input: {
		text: string;
		x: number;
		y: number;
		maxWidth: number;
		size: number;
		font: PdfFont;
		color: string;
		lineHeight?: number;
	},
): number {
	const words = input.text.split(/\s+/).filter(Boolean);
	if (words.length === 0) return input.y;

	const lineHeight = input.size * (input.lineHeight ?? 1.4);
	const color = hexToRgb(input.color);
	let y = input.y;
	let line = "";

	const flush = () => {
		page.drawText(line, {
			x: input.x,
			y,
			size: input.size,
			font: input.font,
			color,
		});
		y -= lineHeight;
		line = "";
	};

	for (const word of words) {
		const candidate = line ? `${line} ${word}` : word;
		if (
			measureText(candidate, input.font, input.size) > input.maxWidth &&
			line
		) {
			flush();
			line = word;
		} else {
			line = candidate;
		}
	}
	if (line) flush();
	return y;
}

/**
 * Página de registro de assinaturas, anexada ao certificado.
 *
 * Existe porque o certificado sozinho prova o que está impresso nele, não
 * quem assinou: o dossiê ficava só no nosso banco e no site de verificação.
 * Aqui ele viaja junto com o arquivo — quem recebe um PDF encaminhado
 * consegue ler quem assinou, quando, como, e conferir a cabeça da trilha.
 *
 * Página própria e sem a arte do evento: sobre fundo escuro a leitura some, e
 * o registro é a parte que precisa ser lida, não admirada.
 *
 * O que é dado pessoal (e-mail, CPF, IP) só sai com `options` ligado. O padrão
 * do evento é o mínimo; a trilha completa continua em `/validar`.
 */
async function drawSignatureLogPage(
	pdf: ReturnType<typeof PDF.create>,
	input: {
		pageWidthPt: number;
		pageHeightPt: number;
		eventName: string;
		code: string;
		verificationUrl: string;
		issuedAt: Date | string;
		entries: SignatureLogEntry[];
		options: SignatureLogOptions;
		getFont: (
			family: string,
			weight: number,
			style?: "normal" | "italic",
		) => Promise<PdfFont>;
	},
): Promise<void> {
	const margin = 48;
	const contentWidth = input.pageWidthPt - margin * 2;
	const regular = await input.getFont("Poppins", 400);
	const bold = await input.getFont("Poppins", 700);
	const primary = "#111111";
	const muted = "#4B5563";
	const rule = "#D1D5DB";

	const newPage = () => {
		const page = pdf.addPage({
			width: input.pageWidthPt,
			height: input.pageHeightPt,
		});
		// Rodapé com código e URL, e sem numeração: o certificado é a peça que a
		// organização desenhou, e um "Página 2" impresso por nós aparece como
		// elemento de layout que ninguém escolheu. A continuação já se anuncia
		// no topo.
		page.drawText(`${input.code} · ${input.verificationUrl}`, {
			x: margin,
			y: margin - 14,
			size: 7.5,
			font: regular,
			color: hexToRgb(muted),
		});
		return page;
	};

	let page = newPage();
	let y = input.pageHeightPt - margin;
	const bottomLimit = margin + 8;

	// Cabeçalho.
	page.drawText("Registro de assinaturas", {
		x: margin,
		y: y - 20,
		size: 20,
		font: bold,
		color: hexToRgb(primary),
	});
	y -= 34;
	y = drawLogParagraph(page, {
		text: `${input.eventName} · certificado ${groupCertificateCode(input.code)}`,
		x: margin,
		y,
		maxWidth: contentWidth,
		size: 10,
		font: regular,
		color: primary,
	});
	y = drawLogParagraph(page, {
		text: `Emitido em ${formatSignatureInstant(input.issuedAt)}. A autenticidade deste arquivo é verificada em ${input.verificationUrl}.`,
		x: margin,
		y,
		maxWidth: contentWidth,
		size: 8.5,
		font: regular,
		color: muted,
	});
	y -= 6;
	page.drawRectangle({
		x: margin,
		y,
		width: contentWidth,
		height: 0.7,
		color: hexToRgb(rule),
	});
	y -= 22;

	const section = (title: string) => {
		page.drawText(title, {
			x: margin,
			y,
			size: 10,
			font: bold,
			color: hexToRgb(primary),
		});
		y -= 20;
	};

	/**
	 * Cabeçalho mínimo das páginas seguintes. Sem ele uma continuação parece
	 * uma folha solta dentro do arquivo.
	 */
	const continuation = () => {
		page.drawText("Registro de assinaturas · continuação", {
			x: margin,
			y: y - 20,
			size: 12,
			font: bold,
			color: hexToRgb(primary),
		});
		y -= 34;
		page.drawRectangle({
			x: margin,
			y,
			width: contentWidth,
			height: 0.7,
			color: hexToRgb(rule),
		});
		y -= 20;
	};

	section("Assinaturas");

	for (const entry of input.entries) {
		const formatted = formatSignatureLogEntry(entry, input.options);
		// Uma entrada ocupa ~90pt no pior caso; quebra antes de começar para
		// não partir um nome no meio.
		if (y - 90 < bottomLimit) {
			page = newPage();
			y = input.pageHeightPt - margin;
			continuation();
		}

		page.drawText(formatted.heading, {
			x: margin,
			y,
			size: 11.5,
			font: bold,
			color: hexToRgb(primary),
		});
		y -= 15;

		for (const detail of formatted.details) {
			y = drawLogParagraph(page, {
				text: detail,
				x: margin,
				y,
				maxWidth: contentWidth,
				size: 9,
				font: regular,
				color: primary,
			});
		}

		if (formatted.steps) {
			y = drawLogParagraph(page, {
				text: formatted.steps,
				x: margin,
				y,
				maxWidth: contentWidth,
				size: 8.5,
				font: regular,
				color: muted,
			});
		}

		if (formatted.chain) {
			y = drawLogParagraph(page, {
				text: formatted.chain,
				x: margin,
				y,
				maxWidth: contentWidth,
				size: 7.5,
				font: regular,
				color: muted,
			});
		}

		y -= 10;
	}

	if (y - 60 < bottomLimit) {
		page = newPage();
		y = input.pageHeightPt - margin;
		continuation();
	}

	y -= 6;
	page.drawRectangle({
		x: margin,
		y,
		width: contentWidth,
		height: 0.7,
		color: hexToRgb(rule),
	});
	y -= 20;

	y = drawLogParagraph(page, {
		text: "Este registro acompanha o certificado e lista as assinaturas coletadas por link, com os instantes de cada passo e a cabeça da trilha de evidências. Os dados completos — inclusive os endereços de acesso — ficam na página pública de verificação indicada acima.",
		x: margin,
		y,
		maxWidth: contentWidth,
		size: 8,
		font: regular,
		color: muted,
	});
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
	/**
	 * Página de registro (evidências) anexada depois do certificado. `null`
	 * ou vazio mantém o PDF de uma página só — é o caso da amostra do editor,
	 * que ainda não tem assinatura para registrar.
	 */
	signatureLog?: {
		entries: SignatureLogEntry[];
		options: SignatureLogOptions;
	} | null;
}): Promise<Uint8Array> {
	const layout = parseCertificateTemplateLayout(input.layout);
	const pdf = PDF.create();
	pdf.setTitle(`Certificado — ${input.snapshot.event.name}`);

	const isLandscape = layout.page.orientation === "landscape";
	const pageWidthPt = mmToPt(isLandscape ? 297 : 210);
	const pageHeightPt = mmToPt(isLandscape ? 210 : 297);
	const page = pdf.addPage({ width: pageWidthPt, height: pageHeightPt });

	await drawBackground(pdf, layout, page, pageWidthPt, pageHeightPt);

	const fontCache = new Map<string, ReturnType<typeof pdf.embedFont>>();
	const getFont = async (
		family: string,
		weight: number,
		style: "normal" | "italic" = "normal",
	) => {
		const key = `${family}@${weight}@${style}`;
		const cached = fontCache.get(key);
		if (cached) return cached;
		const bytes = await loader.getFontBytes(family, weight, style);
		const font = pdf.embedFont(bytes);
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
				{ tone: element.tone, fit: element.fit },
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
				{ tone: element.tone, fit: element.fit, background: "clear" },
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

	const log = input.signatureLog;
	if (log && log.entries.length > 0) {
		await drawSignatureLogPage(pdf, {
			pageWidthPt,
			pageHeightPt,
			eventName: input.snapshot.event.name,
			code: input.code,
			verificationUrl: input.verificationUrl,
			issuedAt: input.issuedAt,
			entries: log.entries,
			options: log.options,
			getFont,
		});
	}

	return (await pdf.save()) as unknown as Uint8Array;
}
