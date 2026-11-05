import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_AVAILABLE_VERSION = "v1" as const;

export const certificateAvailableSchema = z.object({
	participantName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	accessUrl: z.url(),
	certificates: z
		.array(
			z.object({
				label: z.string().trim().min(1),
				workloadText: z.string().trim().min(1),
				code: z.string().trim().min(1),
			}),
		)
		.min(1),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateAvailableProps = z.infer<
	typeof certificateAvailableSchema
>;

export const certificateAvailableSubject = (props: { eventName: string }) =>
	`Seus certificados de ${props.eventName} estão disponíveis`;

export function CertificateAvailableEmail(props: CertificateAvailableProps) {
	return (
		<EmailLayout
			eventName={props.eventName}
			preview="Seus certificados já podem ser baixados."
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Certificados</Text>
			<Text style={emailStyles.title}>
				Seus certificados estão disponíveis
			</Text>
			<Text style={emailStyles.greeting}>
				Olá, {props.participantName}!
			</Text>
			<Text style={emailStyles.paragraph}>
				A organização de {props.eventName} emitiu{" "}
				{props.certificates.length === 1
					? "um certificado"
					: `${props.certificates.length} certificados`}{" "}
				para você. Baixe pelo painel da sua conta.
			</Text>
			<Section style={emailStyles.panel}>
				{props.certificates.map((certificate) => (
					<Text key={certificate.code} style={emailStyles.metaValue}>
						{certificate.label} · {certificate.workloadText} ·
						código {certificate.code}
					</Text>
				))}
			</Section>
			<EmailCta href={props.accessUrl} label="Ver meus certificados" />
		</EmailLayout>
	);
}

export async function renderCertificateAvailable(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateAvailableSchema.parse(props);
	const html = await render(<CertificateAvailableEmail {...parsed} />);
	const text = await render(<CertificateAvailableEmail {...parsed} />, {
		plainText: true,
	});
	return {
		subject: certificateAvailableSubject({ eventName: parsed.eventName }),
		html,
		text,
		templateVersion: CERTIFICATE_AVAILABLE_VERSION,
	};
}

export const certificateAvailablePreviewProps: CertificateAvailableProps = {
	participantName: "Ana Paula de Souza",
	eventName: "Semana de Computação",
	accessUrl: "https://example.com/account/certificates",
	certificates: [
		{
			label: "Participação",
			workloadText: "40 horas",
			code: "ABCD-EFGH-JKLM",
		},
	],
};
