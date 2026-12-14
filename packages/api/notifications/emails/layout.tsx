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
 * Shared dark SECOMP 26 layout for every notification e-mail. Templates only
 * declare their content block; header (logo with text fallback), preview,
 * CTA and footer stay identical across types. Customization is intentionally
 * restricted to the event logo for now (no organizer editor).
 */
export interface EmailLayoutProps {
	/** Used as the header text fallback and the logo alt default. */
	eventName: string;
	preview: string;
	children: React.ReactNode;
	logoUrl?: string;
	logoAlt?: string;
	footerText?: string;
}

/**
 * Only absolute https, non-SVG, non-WebP images are email-safe: most clients
 * refuse SVG and mixed content, and Gmail's proxy recompresses WebP while
 * flattening its alpha channel (Outlook desktop does not render it at all).
 * Anything else falls back to the event name as text.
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
 * Temporary hardcoded palette (SECOMP 26 identity) until organizers get an
 * editor. Mirrors the event theme: primary #5B21B6, secondary #22BFA3.
 *
 * Every text color below is checked for WCAG AA against the surface it is used
 * on: `muted` and `subtle` sit on the card, `mutedStrong` on the panel.
 */
export const palette = {
	pageBg: "#0B0714",
	cardBg: "#150D26",
	headerBg: "#12081F",
	panelBg: "#1D1235",
	border: "#2E1B52",
	primary: "#5B21B6",
	primarySoft: "#A78BFA",
	teal: "#22BFA3",
	tealInk: "#04251E",
	text: "#F4F1FA",
	muted: "#B6AACB",
	/** 6.2:1 on the card, 5.8:1 on the panel — small print stays readable. */
	subtle: "#9C8DB8",
} as const;

const MONO = "'Courier New', Courier, 'Lucida Console', monospace";
const SANS =
	"-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

export function EmailLayout({
	eventName,
	preview,
	children,
	logoUrl,
	logoAlt,
	footerText,
}: EmailLayoutProps) {
	const logoSrc = sanitizeLogoUrl(logoUrl);
	return (
		<Html lang="pt-BR">
			<Head>
				<meta name="color-scheme" content="dark" />
				<meta name="supported-color-schemes" content="dark" />
			</Head>
			<Preview>{preview}</Preview>
			<Body style={baseStyles.body}>
				<Container style={baseStyles.container}>
					<Section style={baseStyles.header}>
						{logoSrc ? (
							<Img
								src={logoSrc}
								alt={logoAlt || eventName}
								width="280"
								style={baseStyles.logo}
							/>
						) : (
							<Text style={baseStyles.brand}>{eventName}</Text>
						)}
					</Section>
					<Section style={baseStyles.content}>{children}</Section>
					<Section style={baseStyles.footer}>
						<Text style={baseStyles.footerText}>
							{footerText ??
								"Você recebeu este e-mail porque se cadastrou neste evento."}
						</Text>
						<Text style={baseStyles.footerBrand}>verifIC</Text>
					</Section>
				</Container>
			</Body>
		</Html>
	);
}

/**
 * Content block styles shared by every template.
 *
 * Type scale: one eyebrow (monospace, brand signature), one sans-serif heading
 * in sentence case, body at 16px. Monospace is reserved for labels and codes —
 * full headings in monospace uppercase with wide tracking wrap badly and slow
 * reading down on the small screens most people open these on.
 */
export const emailStyles = {
	badge: {
		fontFamily: MONO,
		fontSize: "12px",
		fontWeight: "700",
		letterSpacing: "1.5px",
		textTransform: "uppercase" as const,
		color: palette.teal,
		margin: "0 0 10px",
	},
	title: {
		fontFamily: SANS,
		fontSize: "24px",
		lineHeight: "31px",
		fontWeight: "700",
		color: palette.text,
		margin: "0 0 20px",
	},
	greeting: {
		fontSize: "16px",
		lineHeight: "24px",
		fontWeight: "600",
		color: palette.text,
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
		borderLeft: `3px solid ${palette.teal}`,
		borderRadius: "8px",
		padding: "18px 20px",
		margin: "0 0 18px",
	},
	metaLabel: {
		fontFamily: MONO,
		fontSize: "11px",
		fontWeight: "700",
		letterSpacing: "1.2px",
		textTransform: "uppercase" as const,
		color: palette.primarySoft,
		margin: "0 0 4px",
	},
	metaLabelSpaced: {
		marginTop: "14px",
	},
	metaValue: {
		fontSize: "15px",
		lineHeight: "23px",
		fontWeight: "600",
		color: palette.text,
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
		textAlign: "center" as const,
		color: palette.teal,
		margin: "8px 0 4px",
	},
	cta: {
		textAlign: "center" as const,
		padding: "26px 0 4px",
	},
	/**
	 * Outlook (Word engine) ignores padding on inline elements, so the button
	 * is a table cell that carries the padding and background while the anchor
	 * only carries the label. Without this the CTA renders as bare text there.
	 */
	buttonCell: {
		backgroundColor: palette.teal,
		borderRadius: "6px",
		padding: "14px 28px",
		textAlign: "center" as const,
	},
	buttonLink: {
		display: "inline-block",
		fontFamily: MONO,
		fontSize: "14px",
		fontWeight: "700",
		letterSpacing: "1px",
		lineHeight: "18px",
		textTransform: "uppercase" as const,
		color: palette.tealInk,
		textDecoration: "none",
	},
	fallback: {
		fontSize: "12px",
		lineHeight: "19px",
		color: palette.subtle,
		wordBreak: "break-all" as const,
		textAlign: "center" as const,
		margin: "14px 0 0",
	},
	link: {
		color: palette.primarySoft,
		textDecoration: "underline",
	},
} as const;

export const emailFonts = { SANS, MONO } as const;

const baseStyles = {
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
		borderBottom: `4px solid ${palette.teal}`,
		textAlign: "center" as const,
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
		textTransform: "uppercase" as const,
		color: palette.text,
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
} as const;

/** CTA button + fallback link block shared by every template. */
export function EmailCta({
	href,
	label,
	fallbackLabel = "Se o botão não funcionar, acesse este link:",
}: {
	href: string;
	label: string;
	fallbackLabel?: string;
}) {
	return (
		<>
			<Section style={emailStyles.cta}>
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
							<td style={emailStyles.buttonCell}>
								<a href={href} style={emailStyles.buttonLink}>
									{label}
								</a>
							</td>
						</tr>
					</tbody>
				</table>
			</Section>
			<Text style={emailStyles.fallback}>
				{fallbackLabel}
				<br />
				<Link href={href} style={emailStyles.link}>
					{href}
				</Link>
			</Text>
		</>
	);
}

/** Optional "Reason" callout used by removal/cancellation e-mails. */
export function EmailReason({ reason }: { reason: string }) {
	return (
		<Section style={emailStyles.panel}>
			<Text style={emailStyles.metaLabel}>Motivo informado</Text>
			<Text style={emailStyles.metaValueSoft}>{reason}</Text>
		</Section>
	);
}
