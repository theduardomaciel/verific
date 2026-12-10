import { z } from "@verific/zod";

/**
 * Pedido de revisão de carga aberto pelo próprio participante.
 *
 * Client-safe: só zod e constantes, para a API e a interface usarem os mesmos
 * rótulos. O que a pessoa pede é revisão do que entrou na carga dela — não é
 * uma emissão nem uma correção direta, é um recado para a organização olhar.
 */

export const certificateRequestReasons = [
	"missing_activity",
	"wrong_hours",
	"other",
] as const;

export type CertificateRequestReason =
	(typeof certificateRequestReasons)[number];

export const certificateRequestReasonSchema = z.enum(certificateRequestReasons);

export const CERTIFICATE_REQUEST_REASON_LABELS: Record<
	CertificateRequestReason,
	string
> = {
	missing_activity: "Atividade não contabilizada",
	wrong_hours: "Carga horária incorreta",
	other: "Outro problema",
};

export const certificateRequestReasonDescriptions: Record<
	CertificateRequestReason,
	string
> = {
	missing_activity:
		"Participei de uma atividade que não aparece na minha carga.",
	wrong_hours: "As horas registradas não batem com o que participei.",
	other: "Preciso de ajuda com a minha carga horária.",
};

export const certificateRequestStatuses = [
	"open",
	"resolved",
	"dismissed",
] as const;

export type CertificateRequestStatus =
	(typeof certificateRequestStatuses)[number];

export const certificateRequestStatusSchema = z.enum(
	certificateRequestStatuses,
);

export const CERTIFICATE_REQUEST_STATUS_LABELS: Record<
	CertificateRequestStatus,
	string
> = {
	open: "Aberto",
	resolved: "Resolvido",
	dismissed: "Dispensado",
};

export const CERTIFICATE_REQUEST_MESSAGE_MAX = 1000;

/**
 * Mensagem do pedido. Obrigatória quando não há atividade para apontar: o
 * organizador precisa saber o que procurar. Em `missing_activity` a atividade
 * escolhida já diz o que revisar.
 */
export const certificateRequestMessageSchema = z
	.string()
	.trim()
	.max(CERTIFICATE_REQUEST_MESSAGE_MAX);

export function requestMessageRequired(reason: CertificateRequestReason) {
	return reason !== "missing_activity";
}
