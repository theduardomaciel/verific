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
		activities:
			snapshot.activities.map((activity) => activity.title).join(", ") ||
			`${snapshot.activities.length} atividades`,
		do_da: gender === "f" ? "da" : "do",
		no_na: gender === "f" ? "na" : "no",
		realizado: gender === "f" ? "realizada" : "realizado",
	};

	return text
		.replace(/\s+/g, " ")
		.replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (_match, key: string) => {
			return values[key.toLowerCase()] ?? "";
		})
		.replace(/\*\*/g, "")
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
				page.drawText(message, {
					x: rect.x,
					y: rect.y + rect.height - size,
					size,
					font,
					color: hexToRgb(element.color),
					maxWidth: messageWidth,
					lineHeight: size * 1.35,
					alignment: element.align,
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
		const font = await getFont(element.family, element.weight);
		const startSize = element.fontSizePt;
		let size = startSize;
		while (size > element.minFontSizePt) {
			const width = measureText(text, font, size);
			const lines = Math.max(1, Math.ceil(width / rect.width));
			const blockHeight = lines * size * 1.3;
			if (lines <= element.maxLines && blockHeight <= rect.height) break;
			size -= 0.5;
		}
		const y =
			element.anchor === "bottom"
				? rect.y + size * 0.25
				: rect.y + rect.height - size;
		page.drawText(text, {
			x: rect.x,
			y,
			size,
			font,
			color: hexToRgb(element.color),
			maxWidth: rect.width,
			lineHeight: size * 1.3,
			alignment: element.align,
		});
	}

	return (await pdf.save()) as unknown as Uint8Array;
}
