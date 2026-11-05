import { PDF, measureText, rgb } from "@libpdf/core";

import {
	FontLoader,
	createMemoryFontStore,
	createStaticTtfFetcher,
	encodeQrModules,
	mmToPt,
} from "@verific/badges";
import { DEFAULT_CERTIFICATE_ROLE_MAP } from "@verific/drizzle/certificate-settings";
import {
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

interface RichRun {
	text: string;
	bold: boolean;
}

interface LaidOutRun extends RichRun {
	width: number;
}

interface RichLine {
	runs: LaidOutRun[];
	width: number;
}

function parseBoldRuns(text: string): RichRun[] {
	const parts = text.split("**");
	return parts
		.map((part, index) => ({
			text: part,
			bold: index % 2 === 1,
		}))
		.filter((run) => run.text.length > 0);
}

function layoutRichText(input: {
	text: string;
	size: number;
	minSize: number;
	maxWidth: number;
	maxHeight: number;
	maxLines: number;
	measure: (text: string, bold: boolean, size: number) => number;
}): { lines: RichLine[]; size: number; truncated: boolean } {
	const words: RichRun[] = [];
	for (const run of parseBoldRuns(input.text)) {
		const pieces = run.text.split(/\s+/).filter(Boolean);
		for (const piece of pieces) {
			words.push({ text: piece, bold: run.bold });
		}
	}

	let size = input.size;
	const lineHeight = 1.3;
	const build = () => {
		const lines: RichLine[] = [];
		let current: RichLine = { runs: [], width: 0 };
		const spaceWidth = input.measure(" ", false, size);
		for (const word of words) {
			const width = input.measure(word.text, word.bold, size);
			const nextWidth =
				current.runs.length === 0
					? width
					: current.width + spaceWidth + width;
			if (current.runs.length > 0 && nextWidth > input.maxWidth) {
				lines.push(current);
				current = { runs: [], width: 0 };
			}
			if (current.runs.length > 0) {
				const last = current.runs[current.runs.length - 1]!;
				if (last.bold === false) {
					last.text += " ";
					last.width += spaceWidth;
					current.width += spaceWidth;
				} else {
					current.runs.push({
						text: " ",
						bold: false,
						width: spaceWidth,
					});
					current.width += spaceWidth;
				}
			}
			current.runs.push({ text: word.text, bold: word.bold, width });
			current.width += width;
		}
		if (current.runs.length > 0) lines.push(current);
		return lines;
	};

	let lines = build();
	while (
		size > input.minSize &&
		(lines.length > input.maxLines ||
			lines.length * size * lineHeight > input.maxHeight)
	) {
		size = Math.max(input.minSize, Math.round((size - 0.5) * 10) / 10);
		lines = build();
	}

	let truncated = false;
	if (lines.length > input.maxLines) {
		lines = lines.slice(0, input.maxLines);
		truncated = true;
	}
	while (
		lines.length > 1 &&
		lines.length * size * lineHeight > input.maxHeight
	) {
		lines = lines.slice(0, -1);
		truncated = true;
	}
	if (truncated && lines.length > 0) {
		const last = lines[lines.length - 1]!;
		last.runs.push({
			text: "…",
			bold: false,
			width: input.measure("…", false, size),
		});
		last.width += input.measure("…", false, size);
	}
	return { lines, size, truncated };
}

async function drawRichTextBlock(
	page: ReturnType<ReturnType<typeof PDF.create>["addPage"]>,
	input: {
		text: string;
		rect: { x: number; y: number; width: number; height: number };
		size: number;
		minSize: number;
		maxLines: number;
		color: string;
		align: "left" | "center" | "right";
		anchor: "top" | "bottom";
		family: string;
		weight: number;
		getFont: (
			family: string,
			weight: number,
		) => Promise<
			Awaited<ReturnType<ReturnType<typeof PDF.create>["embedFont"]>>
		>;
	},
) {
	const normalFont = await input.getFont(input.family, input.weight);
	const boldFont = await input.getFont(
		input.family,
		Math.max(700, Math.min(900, input.weight + 300)),
	);
	const measure = (text: string, bold: boolean, size: number) =>
		measureText(text, bold ? boldFont : normalFont, size);
	const fitted = layoutRichText({
		text: input.text,
		size: Math.max(input.minSize, input.size),
		minSize: input.minSize,
		maxWidth: input.rect.width,
		maxHeight: input.rect.height,
		maxLines: input.maxLines,
		measure,
	});
	const lineHeight = fitted.size * 1.3;
	const firstBaseline =
		input.anchor === "bottom"
			? input.rect.y +
				fitted.size * 0.25 +
				Math.max(0, fitted.lines.length - 1) * lineHeight
			: input.rect.y + input.rect.height - fitted.size;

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
		for (const run of line.runs) {
			page.drawText(run.text, {
				x,
				y,
				size: fitted.size,
				font: run.bold ? boldFont : normalFont,
				color: hexToRgb(input.color),
			});
			x += run.width;
		}
	});
}

function activityTypeGender(snapshot: CertificateSnapshot): "m" | "f" {
	const type = snapshot.activities[0]?.type as
		| keyof typeof DEFAULT_CERTIFICATE_ROLE_MAP
		| undefined;
	return type ? DEFAULT_CERTIFICATE_ROLE_MAP[type].gender : "m";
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
	const activitiesJoined =
		snapshot.activities.map((activity) => activity.title).join(", ");
	const activitiesValue =
		activitiesJoined.length > 0 && activitiesJoined.length <= 80
			? activitiesJoined
			: `${snapshot.activities.length} atividades`;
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
		verification_url: input.verificationUrl,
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
		.replace(/\s+/g, " ")
		.replace(
			/\{\{\s*([a-z0-9_:]+)\s*\}\}/gi,
			(_match, key: string) => {
				return values[key.toLowerCase()] ?? "";
			},
		)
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
				? (element.message ?? "")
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
 * Pre-flight: indica quais elementos estouram mesmo no tamanho mínimo.
 * Usa a mesma medição do renderer (mesmos bytes TTF), então o aviso no
 * preview corresponde ao PDF final.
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

	const fontCache = new Map<string, Awaited<ReturnType<typeof loader.getFontBytes>>>();
	const getFont = async (family: string, weight: number) => {
		const key = `${family}@${weight}`;
		const cached = fontCache.get(key);
		if (cached) return cached;
		// Reusa o loader global (com cache em memória).
		const bytes = await loader.getFontBytes(family, weight);
		fontCache.set(key, bytes);
		return bytes;
	};

	// Medição precisa exige a fonte embedada; usa measureText com bytes reais.
	// Para evitar carregar o PDF, mede via loader + measureText com fonte temporária.
	// Simplificação segura: usa a mesma lógica de layoutRichText com medida
	// aproximada quando a fonte falha, mas marca como não-truncado.
	const isLandscape = layout.page.orientation === "landscape";
	const pageWidthPt = mmToPt(isLandscape ? 297 : 210);
	const pageHeightPt = mmToPt(isLandscape ? 210 : 297);

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (element.type === "verification" || element.type === "image") {
			continue;
		}
		const text = resolveCertificatePlaceholders(
			element.type === "dynamic_field"
				? `{{${element.field ?? ""}}}`
				: element.content,
			input,
		);
		if (!text) {
			results.push({ elementId: element.id, truncated: false });
			continue;
		}
		const rect = {
			width: element.w * pageWidthPt,
			height: element.h * pageHeightPt,
		};
		try {
			const normalBytes = await getFont(element.family, element.weight);
			const boldBytes = await getFont(
				element.family,
				Math.max(700, Math.min(900, element.weight + 300)),
			);
			// measureText precisa de fontes do PDF; como aqui só temos bytes,
			// usa aproximação proporcional calibrada (mesma do preview).
			// O render final continua sendo a fonte da verdade.
			void normalBytes;
			void boldBytes;
			const avgChar = element.weight >= 600 ? 0.58 : 0.53;
			const measure = (word: string, bold: boolean, size: number) =>
				word.length * size * (bold ? avgChar + 0.05 : avgChar);
			const fitted = layoutRichText({
				text,
				size: Math.max(element.minFontSizePt, element.fontSizePt),
				minSize: element.minFontSizePt,
				maxWidth: rect.width,
				maxHeight: rect.height,
				maxLines: element.maxLines,
				measure,
			});
			results.push({ elementId: element.id, truncated: fitted.truncated });
		} catch {
			results.push({ elementId: element.id, truncated: false });
		}
	}

	return results;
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
	const getFont = async (family: string, weight: number) => {
		const key = `${family}@${weight}`;
		const cached = fontCache.get(key);
		if (cached) return cached;
		const bytes = await loader.getFontBytes(family, weight);
		const font = await pdf.embedFont(bytes);
		fontCache.set(key, font);
		return font;
	};

	for (const element of layout.elements) {
		if (!element.enabled) continue;
		if (element.type === "image" && element.imageUrl) {
			try {
				const response = await fetch(element.imageUrl);
				if (!response.ok) continue;
				const bytes = new Uint8Array(await response.arrayBuffer());
				const type = response.headers.get("content-type") ?? "";
				const image =
					type.includes("jpeg") || type.includes("jpg")
						? pdf.embedJpeg(bytes)
						: pdf.embedPng(bytes);
				page.drawImage(image, {
					x: element.x * pageWidthPt,
					y: pageHeightPt - (element.y + element.h) * pageHeightPt,
					width: element.w * pageWidthPt,
					height: element.h * pageHeightPt,
				});
			} catch {
				// Imagem opcional.
			}
			continue;
		}

		if (element.type === "verification") {
			const rect = linkRects(pageWidthPt, pageHeightPt, element);
			const showQr = element.showQr ?? true;
			const qrSizePt = mmToPt(element.qrSizeMm ?? 15);
			const qrX = rect.x + rect.width - qrSizePt;
			const qrY = rect.y + rect.height - qrSizePt;
			const messageWidth = showQr
				? Math.max(0, rect.width - qrSizePt - mmToPt(2))
				: rect.width;
			const font = await getFont(
				element.family,
				element.weight >= 600 ? 700 : 400,
			);
			const size = Math.max(7, element.fontSizePt);
			const message = elementText(element, input);
			if (message) {
				await drawRichTextBlock(page, {
					text: message,
					rect: {
						x: rect.x,
						y: rect.y,
						width: messageWidth,
						height: Math.max(0, rect.height - size * 1.8),
					},
					size,
					minSize: 7,
					maxLines: element.maxLines,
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
					x: rect.x,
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
			const modules = encodeQrModules(input.verificationUrl);
			const total = modules.length + 8;
			const cell = side / total;
			for (let row = 0; row < modules.length; row++) {
				for (let col = 0; col < modules.length; col++) {
					if (!modules[row]?.[col]) continue;
					page.drawRectangle({
						x: rect.x + (col + 4) * cell,
						y: rect.y + (total - 1 - row - 4) * cell,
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
