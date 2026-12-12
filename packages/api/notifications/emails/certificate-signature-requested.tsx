import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_SIGNATURE_REQUESTED_VERSION = "v1" as const;

export const certificateSignatureRequestedSchema = z.object({
	signerName: z.string().trim().min(1),
	/** Função assumida na assinatura; ausente quando o convite é genérico. */
	signerRole: z.string().trim().min(1).optional(),
	eventName: z.string().trim().min(1),
	institutionName: z.string().trim().min(1).optional(),
	/** Prazo já formatado: o fuso do evento não chega até o template. */
	expiresAtText: z.string().trim().min(1),
	accessUrl: z.url(),
	organizerName: z.string().trim().min(1).optional(),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateSignatureRequestedProps = z.infer<
	typeof certificateSignatureRequestedSchema
>;

export const certificateSignatureRequestedSubject = (props: {
	eventName: string;
}) => `Assine os certificados de ${props.eventName}`;

export function CertificateSignatureRequestedEmail(
	props: CertificateSignatureRequestedProps,
) {
	// Rótulos após o primeiro precisam do respiro extra; o prazo fecha o painel
	// porque é a informação que o convidado procura primeiro.
	const spacedLabel = {
		...emailStyles.metaLabel,
		...emailStyles.metaLabelSpaced,
	};
	const hasOrganizer = Boolean(props.organizerName);
	const hasRole = Boolean(props.signerRole);
	// O convite pode vir sem função e sem instituição: o texto não pode sobrar
	// com vírgula solta nem perder o sentido.
	const qualifiers = `${
		props.signerRole ? `, na função de ${props.signerRole}` : ""
	}${props.institutionName ? `, emitidos por ${props.institutionName}` : ""}`;
	return (
		<EmailLayout
			eventName={props.eventName}
			preview={`Você foi convidado a assinar os certificados de ${props.eventName}.`}
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Assinatura de certificados</Text>
			<Text style={emailStyles.title}>Assine os certificados</Text>
			<Text style={emailStyles.greeting}>Olá, {props.signerName}!</Text>
			<Text style={emailStyles.paragraph}>
				{`A organização de ${props.eventName} convidou você para assinar os certificados do evento${qualifiers}. Sua assinatura é o que atesta a validade dos documentos emitidos aos participantes.`}
			</Text>
			<Section style={emailStyles.panel}>
				<Text style={emailStyles.metaLabel}>Atenção</Text>
				<Text style={emailStyles.metaValue}>
					Este link é pessoal e intransferível.
				</Text>
			</Section>
			<Text style={emailStyles.paragraph}>
				O link está vinculado a este endereço de e-mail. Para assinar,
				você recebe um código de confirmação no mesmo endereço, então
				encaminhar esta mensagem não permite que outra pessoa assine no
				seu lugar.
			</Text>
			<Section style={emailStyles.panel}>
				{props.organizerName ? (
					<>
						<Text style={emailStyles.metaLabel}>
							Solicitado por
						</Text>
						<Text style={emailStyles.metaValue}>
							{props.organizerName}
						</Text>
					</>
				) : null}
				{props.signerRole ? (
					<>
						<Text
							style={
								hasOrganizer
									? spacedLabel
									: emailStyles.metaLabel
							}
						>
							Função
						</Text>
						<Text style={emailStyles.metaValue}>
							{props.signerRole}
						</Text>
					</>
				) : null}
				{props.institutionName ? (
					<>
						<Text
							style={
								hasOrganizer || hasRole
									? spacedLabel
									: emailStyles.metaLabel
							}
						>
							Instituição
						</Text>
						<Text style={emailStyles.metaValue}>
							{props.institutionName}
						</Text>
					</>
				) : null}
				<Text
					style={
						hasOrganizer || hasRole || props.institutionName
							? spacedLabel
							: emailStyles.metaLabel
					}
				>
					Prazo para assinar
				</Text>
				<Text style={emailStyles.metaValue}>{props.expiresAtText}</Text>
			</Section>
			<Text style={emailStyles.paragraph}>
				Para registrar a assinatura eletrônica, guardamos a data e a
				hora da assinatura, o endereço IP e o navegador utilizado e o
				código de confirmação enviado ao seu e-mail.
			</Text>
			<Text style={emailStyles.paragraph}>
				O link expira em {props.expiresAtText}. Depois dessa data é
				preciso pedir um novo convite à organização do evento.
			</Text>
			<EmailCta href={props.accessUrl} label="Assinar os certificados" />
		</EmailLayout>
	);
}

export async function renderCertificateSignatureRequested(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateSignatureRequestedSchema.parse(props);
	const html = await render(
		<CertificateSignatureRequestedEmail {...parsed} />,
	);
	const text = await render(
		<CertificateSignatureRequestedEmail {...parsed} />,
		{
			plainText: true,
		},
	);
	return {
		subject: certificateSignatureRequestedSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_SIGNATURE_REQUESTED_VERSION,
	};
}

export const certificateSignatureRequestedPreviewProps: CertificateSignatureRequestedProps =
	{
		signerName: "Carlos Mendes",
		signerRole: "Coordenação do evento",
		eventName: "Semana de Computação",
		institutionName: "Universidade Federal de Alagoas",
		expiresAtText: "12/03/2026",
		accessUrl: "https://example.com/assinaturas/convite/abc123",
		organizerName: "Ana Paula de Souza",
	};
