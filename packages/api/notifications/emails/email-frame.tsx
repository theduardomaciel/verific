import type { CSSProperties, ReactNode } from "react";

import {
	Body,
	Container,
	Head,
	Html,
	Img,
	Link,
	Preview,
	Section,
	Text,
} from "react-email";

/**
 * Skeleton shared by every notification e-mail: head, header (logo with text
 * fallback), content slot, CTA and footer. Brands differ only by the palette
 * they fill in, so a fix here reaches both the event and the platform e-mails.
 *
 * Event e-mails (`./layout`) and platform e-mails
 * (`./verific-transactional-layout`) keep their own palettes and their own
 * wrapper names; templates never import this module directly.
 */
export interface EmailPalette {
	pageBg: string;
	cardBg: string;
	headerBg: string;
	panelBg: string;
	border: string;
	/** Eyebrow text and confirmation codes. */
	accent: string;
	/** CTA button background. */
	action: string;
	actionInk: string;
	/** Rule under the header and the left edge of panels. */
	rule: string;
	/** Small labels inside panels and inline links. */
	label: string;
	ink: string;
	muted: string;
	subtle: string;
}

const MONO = "'Courier New', Courier, 'Lucida Console', monospace";
const SANS =
	"-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export const emailFonts = { SANS, MONO } as const;

/**
 * Only absolute https, non-SVG, non-WebP images are email-safe: most clients
 * refuse SVG and mixed content, and Gmail's proxy recompresses WebP while
 * flattening its alpha channel (Outlook desktop does not render it at all).
 * Anything else falls back to the wordmark as text.
 */
export function sanitizeLogoUrl(
	logoUrl: string | undefined,
): string | undefined {
	if (!logoUrl) return undefined;
	if (!logoUrl.startsWith("https://")) return undefined;
	if (/\.(svg|webp)([?#]|$)/i.test(logoUrl)) return undefined;
	return logoUrl;
}

/**
 * Type scale: one eyebrow (monospace, brand signature), one sans-serif heading
 * in sentence case, body at 16px. Monospace is reserved for labels and codes —
 * full headings in monospace uppercase with wide tracking wrap badly and slow
 * reading down on the small screens most people open these on.
 */
export interface EmailStyles {
	badge: CSSProperties;
	title: CSSProperties;
	greeting: CSSProperties;
	paragraph: CSSProperties;
	panel: CSSProperties;
	metaLabel: CSSProperties;
	metaLabelSpaced: CSSProperties;
	metaValue: CSSProperties;
	metaValueSoft: CSSProperties;
	code: CSSProperties;
	cta: CSSProperties;
	buttonCell: CSSProperties;
	buttonLink: CSSProperties;
	fallback: CSSProperties;
	link: CSSProperties;
}

/** Frame-level styles; templates never touch these. */
export interface EmailBaseStyles {
	body: CSSProperties;
	container: CSSProperties;
	header: CSSProperties;
	logo: CSSProperties;
	brand: CSSProperties;
	content: CSSProperties;
	footer: CSSProperties;
	footerText: CSSProperties;
	footerBrand: CSSProperties;
}

export interface EmailTheme {
	styles: EmailStyles;
	base: EmailBaseStyles;
}

export function createEmailTheme(palette: EmailPalette): EmailTheme {
	const styles: EmailStyles = {
		badge: {
			fontFamily: MONO,
			fontSize: "12px",
			fontWeight: "700",
			letterSpacing: "1.5px",
			textTransform: "uppercase",
			color: palette.accent,
			margin: "0 0 10px",
		},
		title: {
			fontFamily: SANS,
			fontSize: "24px",
			lineHeight: "31px",
			fontWeight: "700",
			color: palette.ink,
			margin: "0 0 20px",
		},
		greeting: {
			fontSize: "16px",
			lineHeight: "24px",
			fontWeight: "600",
			color: palette.ink,
			margin: "0 0 12px",
		},
		paragraph: {
			fontSize: "16px",
			lineHeight: "25px",
			fontWeight: "400",
			color: palette.muted,
			margin: "0 0 18px",
		},
		panel: {
			backgroundColor: palette.panelBg,
			border: `1px solid ${palette.border}`,
			borderLeft: `3px solid ${palette.rule}`,
			borderRadius: "8px",
			padding: "18px 20px",
			margin: "0 0 18px",
		},
		metaLabel: {
			fontFamily: MONO,
			fontSize: "11px",
			fontWeight: "700",
			letterSpacing: "1.2px",
			textTransform: "uppercase",
			color: palette.label,
			margin: "0 0 4px",
		},
		metaLabelSpaced: {
			marginTop: "14px",
		},
		metaValue: {
			fontSize: "15px",
			lineHeight: "23px",
			fontWeight: "600",
			color: palette.ink,
			margin: "0",
		},
		metaValueSoft: {
			fontSize: "15px",
			lineHeight: "23px",
			fontWeight: "400",
			color: palette.muted,
			margin: "0",
		},
		code: {
			fontFamily: MONO,
			fontSize: "30px",
			lineHeight: "38px",
			fontWeight: "700",
			letterSpacing: "8px",
			textAlign: "center",
			color: palette.accent,
			margin: "8px 0 4px",
		},
		cta: {
			textAlign: "center",
			padding: "26px 0 4px",
		},
		buttonCell: {
			backgroundColor: palette.action,
			borderRadius: "6px",
			padding: "14px 28px",
			textAlign: "center",
		},
		buttonLink: {
			display: "inline-block",
			fontFamily: MONO,
			fontSize: "14px",
			fontWeight: "700",
			letterSpacing: "1px",
			lineHeight: "18px",
			textTransform: "uppercase",
			color: palette.actionInk,
			textDecoration: "none",
		},
		fallback: {
			fontSize: "12px",
			lineHeight: "19px",
			color: palette.subtle,
			wordBreak: "break-all",
			textAlign: "center",
			margin: "16px 0 14px 0",
		},
		link: {
			color: palette.label,
			textDecoration: "underline",
		},
	};

	const base: EmailBaseStyles = {
		body: {
			backgroundColor: palette.pageBg,
			fontFamily: SANS,
			margin: "0",
			padding: "24px 16px",
		},
		container: {
			backgroundColor: palette.cardBg,
			margin: "0 auto",
			maxWidth: "600px",
			border: `1px solid ${palette.border}`,
			borderRadius: "12px",
			overflow: "hidden",
		},
		header: {
			backgroundColor: palette.headerBg,
			borderBottom: `4px solid ${palette.rule}`,
			textAlign: "center",
		},
		logo: {
			display: "block",
			margin: "0 auto",
			padding: "28px 24px",
			maxWidth: "100%",
			height: "auto",
		},
		brand: {
			fontFamily: MONO,
			fontSize: "22px",
			fontWeight: "700",
			letterSpacing: "3px",
			textTransform: "uppercase",
			color: palette.ink,
			padding: "28px 32px",
			margin: "0",
		},
		content: {
			padding: "32px 32px 4px",
		},
		footer: {
			padding: "18px 32px 24px",
			borderTop: `1px solid ${palette.border}`,
		},
		footerText: {
			fontSize: "13px",
			lineHeight: "20px",
			color: palette.subtle,
			margin: "0 0 8px",
		},
		footerBrand: {
			fontFamily: MONO,
			fontSize: "12px",
			fontWeight: "700",
			letterSpacing: "2px",
			color: palette.subtle,
			margin: "0",
		},
	};

	return { styles, base };
}

export interface EmailFrameProps {
	theme: EmailTheme;
	/** Wordmark shown when there is no usable logo, and the logo alt default. */
	brand: string;
	preview: string;
	children: ReactNode;
	logoUrl?: string;
	logoAlt?: string;
	/** Rendered width in pixels; the height stays auto. */
	logoWidth?: number;
	footerText: string;
}

export function EmailFrame({
	theme,
	brand,
	preview,
	children,
	logoUrl,
	logoAlt,
	logoWidth = 280,
	footerText,
}: EmailFrameProps) {
	const { base } = theme;
	const logoSrc = sanitizeLogoUrl(logoUrl);
	return (
		<Html lang="pt-BR">
			<Head>
				<meta name="color-scheme" content="dark" />
				<meta name="supported-color-schemes" content="dark" />
			</Head>
			<Preview>{preview}</Preview>
			<Body style={base.body}>
				<Container style={base.container}>
					<Section style={base.header}>
						{logoSrc ? (
							<Img
								src={logoSrc}
								alt={logoAlt || brand}
								width={logoWidth}
								style={base.logo}
							/>
						) : (
							<Text style={base.brand}>{brand}</Text>
						)}
					</Section>
					<Section style={base.content}>{children}</Section>
					<Section style={base.footer}>
						<Text style={base.footerText}>{footerText}</Text>
						<Text style={base.footerBrand}>verifIC</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	);
}

/**
 * CTA button + fallback link. Outlook (Word engine) ignores padding on inline
 * elements, so the button is a table cell that carries the padding and
 * background while the anchor only carries the label. Without this the CTA
 * renders as bare text there.
 */
export function EmailCtaBlock({
	styles,
	href,
	label,
	fallbackLabel = "Se o botão não funcionar, acesse este link:",
}: {
	styles: EmailStyles;
	href: string;
	label: string;
	fallbackLabel?: string;
}) {
	return (
		<>
			<Section style={styles.cta}>
				<table
					role="presentation"
					align="center"
					border={0}
					cellPadding={0}
					cellSpacing={0}
					style={{ margin: "0 auto" }}
				>
					<tbody>
						<tr>
							<td style={styles.buttonCell}>
								<a href={href} style={styles.buttonLink}>
									{label}
								</a>
							</td>
						</tr>
					</tbody>
				</table>
			</Section>
			<Text style={styles.fallback}>
				{fallbackLabel}
				<br />
				<Link href={href} style={styles.link}>
					{href}
				</Link>
			</Text>
		</>
	);
}
