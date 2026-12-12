import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_SIGNATURE_REMINDER_VERSION = "v1" as const;

export const certificateSignatureReminderSchema = z.object({
	signerName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	/** Prazo já formatado: o fuso do evento não chega até o template. */
	expiresAtText: z.string().trim().min(1),
	accessUrl: z.url(),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateSignatureReminderProps = z.infer<
	typeof certificateSignatureReminderSchema
>;

export const certificateSignatureReminderSubject = (props: {
	eventName: string;
}) => `Lembrete: assine os certificados de ${props.eventName}`;

export function CertificateSignatureReminderEmail(
	props: CertificateSignatureReminderProps,
) {
	return (
		<EmailLayout
			eventName={props.eventName}
			preview={`A assinatura dos certificados de ${props.eventName} ainda está pendente.`}
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Assinatura de certificados</Text>
			<Text style={emailStyles.title}>Sua assinatura está pendente</Text>
			<Text style={emailStyles.greeting}>Olá, {props.signerName}!</Text>
			<Text style={emailStyles.paragraph}>
				Passando para lembrar: o convite para assinar os certificados de{" "}
				{props.eventName} ainda não foi concluído. A assinatura leva
				poucos minutos e é o que libera a emissão dos documentos.
			</Text>
			<Text style={emailStyles.paragraph}>
				O prazo termina em {props.expiresAtText}. Depois dessa data o
				link expira e é preciso pedir um novo convite à organização.
			</Text>
			<Section style={emailStyles.panel}>
				<Text style={emailStyles.metaLabel}>Atenção</Text>
				<Text style={emailStyles.metaValue}>
					Este link é pessoal e intransferível.
				</Text>
			</Section>
			<EmailCta href={props.accessUrl} label="Assinar os certificados" />
		</EmailLayout>
	);
}

export async function renderCertificateSignatureReminder(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateSignatureReminderSchema.parse(props);
	const html = await render(
		<CertificateSignatureReminderEmail {...parsed} />,
	);
	const text = await render(
		<CertificateSignatureReminderEmail {...parsed} />,
		{ plainText: true },
	);
	return {
		subject: certificateSignatureReminderSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_SIGNATURE_REMINDER_VERSION,
	};
}

export const certificateSignatureReminderPreviewProps: CertificateSignatureReminderProps =
	{
		signerName: "Carlos Mendes",
		eventName: "Semana de Computação",
		expiresAtText: "12/03/2026",
		accessUrl: "https://example.com/assinaturas/convite/abc123",
	};
