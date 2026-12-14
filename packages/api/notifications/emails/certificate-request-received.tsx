import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_REQUEST_RECEIVED_VERSION = "v1" as const;

export const certificateRequestReceivedSchema = z.object({
	recipientName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	participantName: z.string().trim().min(1),
	/** Motivo, já em português. */
	reason: z.string().trim().min(1),
	activityTitle: z.string().trim().optional(),
	message: z.string().trim().optional(),
	accessUrl: z.url(),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateRequestReceivedProps = z.infer<
	typeof certificateRequestReceivedSchema
>;

export const certificateRequestReceivedSubject = (props: {
	eventName: string;
}) => `Pedido de revisão de carga em ${props.eventName}`;

export function CertificateRequestReceivedEmail(
	props: CertificateRequestReceivedProps,
) {
	// Só os rótulos depois do primeiro precisam do respiro extra dentro do painel.
	const spacedLabel = {
		...emailStyles.metaLabel,
		...emailStyles.metaLabelSpaced,
	};
	return (
		<EmailLayout
			eventName={props.eventName}
			preview="Um participante pediu revisão da carga horária."
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Certificados</Text>
			<Text style={emailStyles.title}>Pedido de revisão</Text>
			<Text style={emailStyles.greeting}>
				Olá, {props.recipientName}!
			</Text>
			<Text style={emailStyles.paragraph}>
				{props.participantName} pediu revisão da própria carga horária
				em {props.eventName}. O certificado leva em conta a presença
				registrada, então vale conferir a chamada
				{props.activityTitle ? " da atividade citada" : " do evento"}.
			</Text>
			<Section style={emailStyles.panel}>
				{props.activityTitle ? (
					<>
						<Text style={emailStyles.metaLabel}>Atividade</Text>
						<Text style={emailStyles.metaValue}>
							{props.activityTitle}
						</Text>
					</>
				) : null}
				<Text
					style={
						props.activityTitle
							? spacedLabel
							: emailStyles.metaLabel
					}
				>
					Motivo
				</Text>
				<Text style={emailStyles.metaValue}>{props.reason}</Text>
				{props.message ? (
					<>
						<Text style={spacedLabel}>Mensagem</Text>
						<Text style={emailStyles.metaValueSoft}>
							{props.message}
						</Text>
					</>
				) : null}
			</Section>
			<EmailCta href={props.accessUrl} label="Abrir as solicitações" />
		</EmailLayout>
	);
}

export async function renderCertificateRequestReceived(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateRequestReceivedSchema.parse(props);
	const html = await render(<CertificateRequestReceivedEmail {...parsed} />);
	const text = await render(<CertificateRequestReceivedEmail {...parsed} />, {
		plainText: true,
	});
	return {
		subject: certificateRequestReceivedSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_REQUEST_RECEIVED_VERSION,
	};
}

export const certificateRequestReceivedPreviewProps: CertificateRequestReceivedProps =
	{
		recipientName: "Maria Silva",
		eventName: "Semana de Computação",
		participantName: "Ana Paula de Souza",
		reason: "Atividade não contabilizada",
		activityTitle: "Minicurso de Rust",
		message: "Participei dos dois dias, mas só o primeiro apareceu.",
		accessUrl: "https://example.com/dashboard/certificates",
	};
