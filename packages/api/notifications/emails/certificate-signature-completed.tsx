import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_SIGNATURE_COMPLETED_VERSION = "v1" as const;

export const certificateSignatureCompletedSchema = z.object({
	/** Quem recebe: a organização do evento, não o assinante. */
	recipientName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	signerName: z.string().trim().min(1),
	/** Cargo ou título do assinante no evento. */
	signerTitle: z.string().trim().min(1).optional(),
	/** Já formatado no fuso de quem assinou. */
	signedAtText: z.string().trim().min(1),
	authMethodLabel: z.string().trim().min(1),
	dashboardUrl: z.url(),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateSignatureCompletedProps = z.infer<
	typeof certificateSignatureCompletedSchema
>;

export const certificateSignatureCompletedSubject = (props: {
	signerName: string;
	eventName: string;
}) => `${props.signerName} assinou os certificados de ${props.eventName}`;

export function CertificateSignatureCompletedEmail(
	props: CertificateSignatureCompletedProps,
) {
	// Só os rótulos depois do primeiro recebem o respiro extra do painel.
	const spacedLabel = {
		...emailStyles.metaLabel,
		...emailStyles.metaLabelSpaced,
	};
	return (
		<EmailLayout
			eventName={props.eventName}
			preview={`${props.signerName} assinou os certificados de ${props.eventName}.`}
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Assinaturas</Text>
			<Text style={emailStyles.title}>Assinatura registrada</Text>
			<Text style={emailStyles.greeting}>
				Olá, {props.recipientName}!
			</Text>
			<Text style={emailStyles.paragraph}>
				{`${props.signerName}${
					props.signerTitle ? ` (${props.signerTitle})` : ""
				} assinou os certificados de ${props.eventName}. A assinatura já consta no histórico do evento.`}
			</Text>
			<Section style={emailStyles.panel}>
				<Text style={emailStyles.metaLabel}>Assinado em</Text>
				<Text style={emailStyles.metaValue}>{props.signedAtText}</Text>
				<Text style={spacedLabel}>Autenticação</Text>
				<Text style={emailStyles.metaValue}>
					{props.authMethodLabel}
				</Text>
				<Text style={spacedLabel}>Assinante</Text>
				<Text style={emailStyles.metaValue}>{props.signerName}</Text>
			</Section>
			<Text style={emailStyles.paragraph}>
				O registro da assinatura eletrônica — data e hora, endereço IP,
				navegador utilizado e código de confirmação — fica disponível no
				painel do evento junto com os documentos assinados.
			</Text>
			<EmailCta href={props.dashboardUrl} label="Ver assinaturas" />
		</EmailLayout>
	);
}

export async function renderCertificateSignatureCompleted(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateSignatureCompletedSchema.parse(props);
	const html = await render(
		<CertificateSignatureCompletedEmail {...parsed} />,
	);
	const text = await render(
		<CertificateSignatureCompletedEmail {...parsed} />,
		{ plainText: true },
	);
	return {
		subject: certificateSignatureCompletedSubject({
			signerName: parsed.signerName,
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_SIGNATURE_COMPLETED_VERSION,
	};
}

export const certificateSignatureCompletedPreviewProps: CertificateSignatureCompletedProps =
	{
		recipientName: "Ana Paula de Souza",
		eventName: "Semana de Computação",
		signerName: "Carlos Mendes",
		signerTitle: "Coordenação do evento",
		signedAtText: "05/02/2026, 14:32",
		authMethodLabel: "Código por e-mail",
		dashboardUrl: "https://example.com/dashboard/assinaturas",
	};
