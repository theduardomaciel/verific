import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_SIGNATURE_OTP_VERSION = "v1" as const;

export const certificateSignatureOtpSchema = z.object({
	signerName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	/** Exatamente seis dígitos: o código é gerado e conferido nesse formato. */
	code: z
		.string()
		.trim()
		.regex(/^\d{6}$/, "O código deve ter seis dígitos."),
	expiresInMinutes: z.number().int().positive(),
});

export type CertificateSignatureOtpProps = z.infer<
	typeof certificateSignatureOtpSchema
>;

/**
 * Assunto fixo e sem o código: notificações de sistema e prévias de tela
 * bloqueada mostram o assunto e não devem expor o código de confirmação.
 */
export const certificateSignatureOtpSubject = (
	_props: { eventName?: string } = {},
) => "Seu código de assinatura";

export function CertificateSignatureOtpEmail(
	props: CertificateSignatureOtpProps,
) {
	return (
		<EmailLayout
			eventName={props.eventName}
			preview={`Seu código de assinatura de ${props.eventName}.`}
		>
			<Text style={emailStyles.badge}>Assinatura</Text>
			<Text style={emailStyles.title}>Seu código de assinatura</Text>
			<Text style={emailStyles.greeting}>Olá, {props.signerName}!</Text>
			<Text style={emailStyles.paragraph}>
				Use o código abaixo para confirmar sua assinatura dos
				certificados de {props.eventName}.
			</Text>
			<Section style={emailStyles.panel}>
				<Text style={emailStyles.metaLabel}>Código de confirmação</Text>
				<Text style={emailStyles.code}>{props.code}</Text>
			</Section>
			<Text style={emailStyles.paragraph}>
				O código vale por {props.expiresInMinutes} minutos e só pode ser
				usado uma vez.
			</Text>
			<Text style={emailStyles.paragraph}>
				Se você não pediu este código, ignore esta mensagem. Não
				compartilhe o código com ninguém.
			</Text>
		</EmailLayout>
	);
}

export async function renderCertificateSignatureOtp(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateSignatureOtpSchema.parse(props);
	const html = await render(<CertificateSignatureOtpEmail {...parsed} />);
	const text = await render(<CertificateSignatureOtpEmail {...parsed} />, {
		plainText: true,
	});
	return {
		subject: certificateSignatureOtpSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_SIGNATURE_OTP_VERSION,
	};
}

export const certificateSignatureOtpPreviewProps: CertificateSignatureOtpProps =
	{
		signerName: "Carlos Mendes",
		eventName: "Semana de Computação",
		code: "314259",
		expiresInMinutes: 15,
	};
