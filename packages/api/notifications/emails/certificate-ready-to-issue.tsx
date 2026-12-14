import { Fragment } from "react";

import { render, Section, Text } from "react-email";

import { z } from "@verific/zod";

import { EmailCta, EmailLayout, emailStyles } from "./layout";

import type { RenderedTemplate } from "../templates";

export const CERTIFICATE_READY_TO_ISSUE_VERSION = "v1" as const;

export const certificateReadyToIssueSchema = z.object({
	participantName: z.string().trim().min(1),
	eventName: z.string().trim().min(1),
	accessUrl: z.url(),
	/** O que a pessoa pode emitir agora, com a carga de cada documento. */
	options: z
		.array(
			z.object({
				label: z.string().trim().min(1),
				workloadText: z.string().trim().min(1),
			}),
		)
		.min(1),
	totalWorkloadText: z.string().trim().min(1),
	logoUrl: z.string().optional(),
	logoAlt: z.string().trim().optional(),
});

export type CertificateReadyToIssueProps = z.infer<
	typeof certificateReadyToIssueSchema
>;

export const certificateReadyToIssueSubject = (props: { eventName: string }) =>
	`Seu certificado de ${props.eventName} está pronto para emitir`;

export function CertificateReadyToIssueEmail(
	props: CertificateReadyToIssueProps,
) {
	// Só os rótulos depois do primeiro precisam do respiro extra dentro do painel.
	const spacedLabel = {
		...emailStyles.metaLabel,
		...emailStyles.metaLabelSpaced,
	};
	return (
		<EmailLayout
			eventName={props.eventName}
			preview="Os certificados que você pode emitir já estão liberados."
			logoUrl={props.logoUrl}
			logoAlt={props.logoAlt}
		>
			<Text style={emailStyles.badge}>Certificados</Text>
			<Text style={emailStyles.title}>
				Você já pode emitir seu certificado
			</Text>
			<Text style={emailStyles.greeting}>
				Olá, {props.participantName}!
			</Text>
			<Text style={emailStyles.paragraph}>
				A organização de {props.eventName} liberou a emissão dos
				certificados pelos participantes. Sua carga horária apurada é de{" "}
				{props.totalWorkloadText}, e você escolhe o que emitir:
			</Text>
			<Section style={emailStyles.panel}>
				{props.options.map((option, index) => (
					<Fragment key={option.label}>
						<Text
							style={
								index > 0 ? spacedLabel : emailStyles.metaLabel
							}
						>
							{option.label}
						</Text>
						<Text style={emailStyles.metaValue}>
							{option.workloadText}
						</Text>
					</Fragment>
				))}
			</Section>
			<Text style={emailStyles.paragraph}>
				Na página de certificados você confere seus dados antes de
				emitir. O documento fica definitivo assim que é gerado.
			</Text>
			<EmailCta href={props.accessUrl} label="Emitir meu certificado" />
		</EmailLayout>
	);
}

export async function renderCertificateReadyToIssue(
	props: Record<string, unknown>,
): Promise<RenderedTemplate> {
	const parsed = certificateReadyToIssueSchema.parse(props);
	const html = await render(<CertificateReadyToIssueEmail {...parsed} />);
	const text = await render(<CertificateReadyToIssueEmail {...parsed} />, {
		plainText: true,
	});
	return {
		subject: certificateReadyToIssueSubject({
			eventName: parsed.eventName,
		}),
		html,
		text,
		templateVersion: CERTIFICATE_READY_TO_ISSUE_VERSION,
	};
}

export const certificateReadyToIssuePreviewProps: CertificateReadyToIssueProps =
	{
		participantName: "Ana Paula de Souza",
		eventName: "Semana de Computação",
		accessUrl: "https://example.com/certificados/semana-de-computacao",
		options: [
			{ label: "Total do evento", workloadText: "40 horas" },
			{ label: "Participação no evento", workloadText: "2 horas" },
			{ label: "Minicurso de Rust", workloadText: "4 horas" },
		],
		totalWorkloadText: "40 horas",
	};
