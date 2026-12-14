import { Fragment } from "react";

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
	// Só os rótulos depois do primeiro precisam do respiro extra dentro do painel.
	const spacedLabel = {
		...emailStyles.metaLabel,
		...emailStyles.metaLabelSpaced,
	};
	return (
		<EmailLayout
			eventName={props.eventName}
			preview="Os certificados emitidos para você já podem ser baixados."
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
				para você. Os documentos já podem ser baixados na sua página de
				certificados.
			</Text>
			<Section style={emailStyles.panel}>
				{props.certificates.map((certificate, index) => (
					<Fragment key={certificate.code}>
						<Text
							style={
								index > 0 ? spacedLabel : emailStyles.metaLabel
							}
						>
							{certificate.code}
						</Text>
						<Text style={emailStyles.metaValue}>
							{certificate.label} · {certificate.workloadText}
						</Text>
					</Fragment>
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
	accessUrl: "https://example.com/certificados/semana-de-computacao",
	certificates: [
		{
			label: "Total do evento",
			workloadText: "40 horas",
			code: "ABCD-EFGH-JKLM",
		},
	],
};
