import type { ReactNode } from "react";

import { Section, Text } from "react-email";

import {
	createEmailTheme,
	EmailCtaBlock,
	EmailFrame,
	type EmailPalette,
} from "./email-frame";

export { emailFonts, sanitizeLogoUrl } from "./email-frame";

/**
 * Shared dark SECOMP 26 layout for every notification e-mail. Templates only
 * declare their content block; the frame in `./email-frame` owns the header
 * (logo with text fallback), preview, CTA and footer. Customization is
 * intentionally restricted to the event logo for now (no organizer editor).
 */
export interface EmailLayoutProps {
	/** Used as the header text fallback and the logo alt default. */
	eventName: string;
	preview: string;
	children: ReactNode;
	logoUrl?: string;
	logoAlt?: string;
	footerText?: string;
}

/**
 * Temporary hardcoded palette (SECOMP 26 identity) until organizers get an
 * editor. Mirrors the event theme: accent #22BFA3, labels #A78BFA.
 *
 * Every text color below is checked for WCAG AA against the surface it is used
 * on: `muted` and `subtle` sit on the card, `muted` again on the panel.
 */
export const palette: EmailPalette = {
	pageBg: "#0B0714",
	cardBg: "#150D26",
	headerBg: "#12081F",
	panelBg: "#1D1235",
	border: "#2E1B52",
	accent: "#22BFA3",
	action: "#22BFA3",
	actionInk: "#04251E",
	rule: "#22BFA3",
	label: "#A78BFA",
	ink: "#F4F1FA",
	muted: "#B6AACB",
	subtle: "#9C8DB8",
};

const theme = createEmailTheme(palette);

/** Content block styles shared by every event template. */
export const emailStyles = theme.styles;

export function EmailLayout({
	eventName,
	preview,
	children,
	logoUrl,
	logoAlt,
	footerText,
}: EmailLayoutProps) {
	return (
		<EmailFrame
			theme={theme}
			brand={eventName}
			preview={preview}
			logoUrl={logoUrl}
			logoAlt={logoAlt}
			logoWidth={280}
			footerText={
				footerText ??
				"Você recebeu este e-mail porque se cadastrou neste evento."
			}
		>
			{children}
		</EmailFrame>
	);
}

export function EmailCta({
	href,
	label,
	fallbackLabel,
}: {
	href: string;
	label: string;
	fallbackLabel?: string;
}) {
	return (
		<EmailCtaBlock
			styles={emailStyles}
			href={href}
			label={label}
			fallbackLabel={fallbackLabel}
		/>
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
