import { render, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_MINIMUM_NOT_MET_VERSION = "v1" as const;

export const certificateMinimumNotMetSchema = z.object({
	participantName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	accessUrl: z.url(),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateMinimumNotMetProps = z.infer<
	typeof certificateMinimumNotMetSchema
>;

export const certificateMinimumNotMetSubject = (props: { eventName: string }) =>
	`Certificado de ${props.eventName}: carga mínima não atingida`;

export function CertificateMinimumNotMetEmail(
	props: CertificateMinimumNotMetProps,
) {
	return (
		<EmailLayout
			eventName={props.eventName}
			preview="Sua participação não atingiu a carga mínima para o certificado."
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Certificados</Text>
			<Text style={emailStyles.title}>
				Carga horária mínima não atingida
			</Text>
			<Text style={emailStyles.greeting}>
				Olá, {props.participantName}!
			</Text>
			<Text style={emailStyles.paragraph}>
				Sua participação em {props.eventName} não atingiu a carga
				horária mínima definida para a emissão do certificado.
			</Text>
			<Text style={emailStyles.paragraph}>
				O certificado considera a presença registrada nas atividades do
				evento. Se você participou de algo que não entrou na conta, peça
				uma revisão pela página de certificados: a organização confere a
				chamada e corrige a presença se for o caso.
			</Text>
			<EmailCta href={props.accessUrl} label="Abrir o evento" />
		</EmailLayout>
	);
}

export async function renderCertificateMinimumNotMet(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateMinimumNotMetSchema.parse(props);
	const html = await render(<CertificateMinimumNotMetEmail {...parsed} />);
	const text = await render(<CertificateMinimumNotMetEmail {...parsed} />, {
		plainText: true,
	});
	return {
		subject: certificateMinimumNotMetSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_MINIMUM_NOT_MET_VERSION,
	};
}

export const certificateMinimumNotMetPreviewProps: CertificateMinimumNotMetProps =
	{
		participantName: "Ana Paula de Souza",
		eventName: "Semana de Computação",
		accessUrl: "https://example.com/certificados/semana-de-computacao",
	};
