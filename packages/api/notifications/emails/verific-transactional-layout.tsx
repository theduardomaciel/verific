import type { ReactNode } from "react";

import {
	createEmailTheme,
	EmailCtaBlock,
	EmailFrame,
	type EmailPalette,
} from "./email-frame";

export { emailFonts as verificEmailFonts } from "./email-frame";
export { sanitizeLogoUrl as sanitizeVerificLogoUrl } from "./email-frame";

/**
 * Shared "verifIC" platform layout for transactional e-mails that are NOT
 * tied to an event's identity (project sharing, project deletion, e-mail quota
 * warnings, account-level notices). Uses the verifIC brand: blue tones + the
 * verifIC logo, with a text fallback to "verifIC".
 *
 * Event-scoped e-mails keep using `./layout` (SECOMP palette + event logo);
 * both wrappers render the same frame with a different palette.
 */
export interface VerificTransactionalLayoutProps {
	/** Used as the header text fallback and the logo alt default. */
	brandName?: string;
	preview: string;
	children: ReactNode;
	logoUrl?: string;
	logoAlt?: string;
	footerText?: string;
}

/**
 * Every text color is checked for WCAG AA against the surface it is used on.
 * `action` is one step darker than the brand blue (#3B82F6) so white button
 * labels reach 5.2:1 instead of 3.7:1.
 */
export const verificPalette: EmailPalette = {
	pageBg: "#0B1020",
	cardBg: "#111827",
	headerBg: "#0F172A",
	panelBg: "#1E293B",
	border: "#1E3A8A",
	accent: "#60A5FA",
	action: "#2563EB",
	actionInk: "#FFFFFF",
	rule: "#2563EB",
	label: "#93C5FD",
	ink: "#F8FAFC",
	muted: "#CBD5E1",
	subtle: "#94A3B8",
};

const theme = createEmailTheme(verificPalette);

/** Content block styles shared by every platform template. */
export const verificEmailStyles = theme.styles;

export function VerificTransactionalLayout({
	brandName = "verifIC",
	preview,
	children,
	logoUrl,
	logoAlt,
	footerText,
}: VerificTransactionalLayoutProps) {
	return (
		<EmailFrame
			theme={theme}
			brand={brandName}
			preview={preview}
			logoUrl={logoUrl}
			logoAlt={logoAlt}
			logoWidth={200}
			footerText={
				footerText ??
				"Você recebeu este e-mail porque tem uma conta na verifIC."
			}
		>
			{children}
		</EmailFrame>
	);
}

export function VerificEmailCta({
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
			styles={verificEmailStyles}
			href={href}
			label={label}
			fallbackLabel={fallbackLabel}
		/>
	);
}
