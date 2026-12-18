import { z } from "@verific/zod";

import { activityCategories, activityCategoryLabels } from "./enum/category";
import { WALL_TIME_REGEX } from "./time";

/**
 * Configuração de certificados por evento (`projects.certificate_settings`).
 *
 * Client-safe: só zod e constantes. O parser sempre devolve um objeto
 * completo, com defaults, mesmo para linhas antigas/null.
 */

export const CERTIFICATE_SETTINGS_VERSION = 1 as const;

export type ActivityCategory = (typeof activityCategories)[number];

export interface CertificateRole {
	role: string;
	gender: "m" | "f";
}

export const DEFAULT_CERTIFICATE_ROLE_MAP: Record<
	ActivityCategory,
	CertificateRole
> = {
	lecture: { role: "palestrante", gender: "f" },
	workshop: { role: "ministrante", gender: "f" },
	"round-table": { role: "integrante", gender: "f" },
	course: { role: "ministrante", gender: "m" },
	seminar: { role: "palestrante", gender: "m" },
	competition: { role: "participante", gender: "f" },
	hackathon: { role: "participante", gender: "m" },
	ceremony: { role: "participante", gender: "f" },
	other: { role: "participante", gender: "m" },
};

export const certificateRoleSchema = z.object({
	role: z.string().trim().min(1).max(60),
	gender: z.enum(["m", "f"]).default("m"),
});

const wallTimeSchema = z.string().regex(WALL_TIME_REGEX, "Use HH:mm.");

export const certificateReceptionPeriodSchema = z.object({
	id: z.string().trim().min(1).max(40),
	label: z.string().trim().min(1).max(40),
	start: wallTimeSchema,
	end: wallTimeSchema,
	minutes: z
		.number()
		.int()
		.min(0)
		.max(24 * 60),
});

function wallMinutes(time: string): number {
	const [hour, minute] = time.split(":").map(Number);
	return hour! * 60 + minute!;
}

export const certificateSettingsSchema = z
	.object({
		version: z.literal(CERTIFICATE_SETTINGS_VERSION).default(1),
		/**
		 * Quem emite o certificado. `organizer` é o fluxo atual: a organização
		 * monta a prévia e emite para quem escolher. `on_demand` manda um
		 * convite e o próprio titular emite, escolhendo entre o certificado do
		 * evento (total oficial) e os por atividade.
		 *
		 * Faz parte do selo: trocar o modo depois de emitir deixaria o mesmo
		 * evento com titulares em escopos diferentes, que é exatamente o que o
		 * selo existe para impedir.
		 */
		issuance: z
			.object({
				mode: z.enum(["organizer", "on_demand"]).default("organizer"),
			})
			.default({ mode: "organizer" }),
		/**
		 * Assinaturas no certificado.
		 *
		 * `none` — o evento não coleta assinatura por link; a biblioteca continua
		 * aceitando PNG enviado pela organização.
		 * `collect` — o organizador pode convidar signatários, mas emitir não
		 * espera: um convite pendente não trava o evento.
		 * `required` — emitir exige que todo convite vivo esteja assinado; é o
		 * portão que impede publicar um certificado sem as assinaturas que ele
		 * promete imprimir.
		 */
		signaturePolicy: z
			.object({
				mode: z.enum(["none", "collect", "required"]).default("none"),
			})
			.default({ mode: "none" }),
		/**
		 * Página de registro de assinaturas anexada ao PDF do certificado.
		 *
		 * `enabled` liga a página; os outros três decidem se dado pessoal do
		 * signatário viaja dentro do arquivo. O padrão é o mínimo — nome,
		 * cargo, método, instantes e a cabeça da trilha —, porque o PDF é
		 * encaminhado e guardado, e a trilha completa continua em `/validar`.
		 *
		 * Fica **fora** de `SEALED_SETTING_KEYS` de propósito: o selo congela
		 * as regras que definem o que o certificado certifica, e isto muda
		 * apenas o que a próxima renderização imprime.
		 */
		signatureLog: z
			.object({
				enabled: z.boolean().default(true),
				showEmail: z.boolean().default(false),
				showCpf: z.boolean().default(false),
				showIp: z.boolean().default(false),
			})
			.default({
				enabled: true,
				showEmail: false,
				showCpf: false,
				showIp: false,
			}),
		issuer: z
			.object({
				institution: z.string().trim().max(240).default(""),
				institutionArticle: z.enum(["O", "A", ""]).default("O"),
				edition: z.string().trim().max(40).nullable().default(null),
				acronym: z.string().trim().max(40).nullable().default(null),
				modality: z
					.enum(["presencial", "online", "hibrido"])
					.default("presencial"),
			})
			.default({
				institution: "",
				institutionArticle: "O",
				edition: null,
				acronym: null,
				modality: "presencial",
			}),
		reception: z
			.object({
				mode: z.enum(["fixed", "periods"]).default("fixed"),
				fixedMinutesPerDay: z
					.number()
					.int()
					.min(0)
					.max(24 * 60)
					.default(0),
				periods: z.array(certificateReceptionPeriodSchema).default([]),
				/**
				 * A recepção só entra na carga de quem participou de ao menos
				 * uma atividade. Sem esse piso, um check-in no credenciamento
				 * sozinho vira certificado de horas para quem não assistiu nada.
				 *
				 * Selado junto com o resto da recepção: mudar isso reescreve a
				 * carga de todo certificado emitido depois.
				 */
				requiresActivity: z.boolean().default(true),
			})
			.default({
				mode: "fixed",
				fixedMinutesPerDay: 0,
				periods: [],
				requiresActivity: true,
			})
			.superRefine((reception, ctx) => {
				if (reception.mode !== "periods") return;
				if (reception.periods.length === 0) {
					ctx.addIssue({
						code: "custom",
						path: ["periods"],
						message: "Defina ao menos um período.",
					});
					return;
				}
				const sorted = [...reception.periods].sort(
					(a, b) => wallMinutes(a.start) - wallMinutes(b.start),
				);
				for (let index = 0; index < sorted.length; index++) {
					const period = sorted[index]!;
					if (wallMinutes(period.start) >= wallMinutes(period.end)) {
						ctx.addIssue({
							code: "custom",
							path: ["periods", index, "end"],
							message:
								"O fim do período deve ser depois do início.",
						});
					}
					const previous = sorted[index - 1];
					if (
						previous &&
						wallMinutes(period.start) < wallMinutes(previous.end)
					) {
						ctx.addIssue({
							code: "custom",
							path: ["periods", index, "start"],
							message: "Os períodos não podem se sobrepor.",
						});
					}
				}
			}),
		minimumWorkload: z
			.object({
				enabled: z.boolean().default(false),
				minutes: z
					.number()
					.int()
					.min(0)
					.max(24 * 60 * 366)
					.default(0),
				notify: z.boolean().default(true),
			})
			.default({ enabled: false, minutes: 0, notify: true })
			.superRefine((minimum, ctx) => {
				if (minimum.enabled && minimum.minutes <= 0) {
					ctx.addIssue({
						code: "custom",
						path: ["minutes"],
						message:
							"Informe a carga mínima em minutos quando a regra está ativa.",
					});
				}
			}),
		publicPage: z
			.object({
				nameMode: z.enum(["full", "masked"]).default("full"),
				/** Campos do formulário liberados na verificação pública. */
				allowedFormFieldKeys: z
					.array(z.string().trim().min(1))
					.default([]),
				/**
				 * Liberados, mas com o valor coberto — o titular reconhece o
				 * próprio documento sem que ele seja publicado. Campo sensível
				 * (CPF, RG, telefone…) cai aqui mesmo fora desta lista: quem
				 * decide é `publicFieldMode`.
				 */
				maskedFormFieldKeys: z
					.array(z.string().trim().min(1))
					.default([]),
			})
			.default({
				nameMode: "full",
				allowedFormFieldKeys: [],
				maskedFormFieldKeys: [],
			}),
		/**
		 * O que o titular pode emitir no modo `on_demand` — a organização
		 * escolhe quais documentos ficam disponíveis na página de
		 * certificados. No modo `organizer` não muda nada: a emissão pela
		 * prévia usa o escopo que a organização escolher.
		 *
		 * Fica fora do selo de propósito. Esconder um documento não cria
		 * horas: quando o escopo volta a ficar disponível, a política de
		 * sobreposição sobre o mesmo tipo continua valendo.
		 */
		holderScopes: z
			.object({
				event: z.boolean().default(true),
				reception: z.boolean().default(true),
				activity: z.boolean().default(true),
			})
			.default({ event: true, reception: true, activity: true })
			.superRefine((scopes, ctx) => {
				if (scopes.event || scopes.reception || scopes.activity) {
					return;
				}
				ctx.addIssue({
					code: "custom",
					path: ["event"],
					message:
						"Deixe ao menos um documento para o titular emitir. Para emitir tudo pela organização, troque o modo de emissão.",
				});
			}),
		speakerMode: z.enum(["aggregate", "per_activity"]).default("aggregate"),
		monitorMode: z.enum(["aggregate", "per_activity"]).default("aggregate"),
		/**
		 * Todas as atividades emitem o documento por atividade do participante,
		 * inclusive as criadas depois.
		 *
		 * Opcional porque as linhas gravadas antes de a tela separar "todas" de
		 * "nenhuma" não têm a marca: `allActivitiesEmit` a deriva da lista, que
		 * vazia valia como todas.
		 */
		perActivityParticipantAll: z.boolean().optional(),
		/**
		 * Atividades que emitem o documento por atividade do participante.
		 *
		 * Vale quando `perActivityParticipantAll` está desligado: aí a lista é
		 * explícita, vazia significa nenhuma, e atividades criadas depois não
		 * entram sozinhas.
		 */
		perActivityParticipantActivityIds: z.array(z.uuid()).default([]),
		/**
		 * block (padrão) = a mesma pessoa não pode ter o total e as partes
		 * (por tipo): ter o total bloqueia os documentos por atividade e o de
		 * participação no evento, e ter qualquer um deles bloqueia o total.
		 * Evita que a pessoa some as cargas de PDFs sobrepostos por conta
		 * própria. allow = o total e as partes podem coexistir; o total é o
		 * documento oficial e os demais são partes dele. Opt-in explícito,
		 * para instituições que aceitam documentos sobrepostos.
		 */
		overlapPolicy: z.enum(["allow", "block"]).default("block"),
		/** Edição do nome por evento pelos participantes (antes do arquivo). */
		nameEdit: z
			.object({
				allowParticipantEdit: z.boolean().default(false),
			})
			.default({ allowParticipantEdit: false }),
		/**
		 * Campos do formulário que o titular pode corrigir na conferência
		 * antes de emitir o próprio certificado. As chaves são as do
		 * formulário do evento (`form_field.key`).
		 *
		 * Fora do selo: liberar uma correção não muda o que o certificado
		 * certifica — a carga vem da presença, das atividades e da recepção.
		 * Pergunta ainda sem resposta continua preenchível mesmo fora da
		 * lista: um campo obrigatório criado depois da inscrição travaria a
		 * emissão de todo mundo.
		 */
		confirmation: z
			.object({
				editableFieldKeys: z
					.array(z.string().trim().min(1))
					.default([]),
			})
			.default({ editableFieldKeys: [] }),
		roleMap: z
			.preprocess(
				(value) => ({
					...DEFAULT_CERTIFICATE_ROLE_MAP,
					...(value && typeof value === "object" ? value : {}),
				}),
				z.record(z.enum(activityCategories), certificateRoleSchema),
			)
			.default(DEFAULT_CERTIFICATE_ROLE_MAP),
		notifications: z
			.object({
				sendAvailable: z.boolean().default(true),
				sendMinimumNotMet: z.boolean().default(true),
				/**
				 * Convite para o titular emitir o próprio certificado (modo
				 * `on_demand`).
				 */
				sendReadyToIssue: z.boolean().default(true),
			})
			.default({
				sendAvailable: true,
				sendMinimumNotMet: true,
				sendReadyToIssue: true,
			}),
	})
	.default({
		version: 1,
		issuance: { mode: "organizer" },
		signaturePolicy: { mode: "none" },
		signatureLog: {
			enabled: true,
			showEmail: false,
			showCpf: false,
			showIp: false,
		},
		issuer: {
			institution: "",
			institutionArticle: "O",
			edition: null,
			acronym: null,
			modality: "presencial",
		},
		reception: {
			mode: "fixed",
			fixedMinutesPerDay: 0,
			periods: [],
			requiresActivity: true,
		},
		minimumWorkload: { enabled: false, minutes: 0, notify: true },
		publicPage: {
			nameMode: "full",
			allowedFormFieldKeys: [],
			maskedFormFieldKeys: [],
		},
		speakerMode: "aggregate",
		monitorMode: "aggregate",
		perActivityParticipantActivityIds: [],
		holderScopes: { event: true, reception: true, activity: true },
		overlapPolicy: "block",
		nameEdit: { allowParticipantEdit: false },
		confirmation: { editableFieldKeys: [] },
		roleMap: DEFAULT_CERTIFICATE_ROLE_MAP,
		notifications: {
			sendAvailable: true,
			sendMinimumNotMet: true,
			sendReadyToIssue: true,
		},
	});

export type CertificateSettings = z.infer<typeof certificateSettingsSchema>;

/** Os dois campos que decidem quais atividades emitem o documento por atividade. */
export type PerActivityParticipantSelection = Pick<
	CertificateSettings,
	"perActivityParticipantAll" | "perActivityParticipantActivityIds"
>;

/**
 * Todas as atividades emitem o documento por atividade do participante.
 *
 * A marca é opcional para que uma linha antiga, gravada quando a lista vazia
 * valia como todas, continue emitindo o mesmo: sem a marca, quem decide é a
 * lista.
 */
export function allActivitiesEmit(
	selection: PerActivityParticipantSelection,
): boolean {
	if (selection.perActivityParticipantAll !== undefined) {
		return selection.perActivityParticipantAll;
	}
	return selection.perActivityParticipantActivityIds.length === 0;
}

/**
 * A atividade está liberada para o documento por atividade do participante.
 *
 * Esta é a única regra que decide — tela e emissão precisam concordar.
 */
export function allowsPerActivityParticipant(
	selection: PerActivityParticipantSelection,
	activityId: string,
): boolean {
	if (allActivitiesEmit(selection)) return true;
	return selection.perActivityParticipantActivityIds.includes(activityId);
}

/**
 * Completa a marca de "todas as atividades" em uma linha gravada antes de ela
 * existir: lista vazia significava todas, e uma lista explícita significava
 * exatamente aquelas atividades.
 */
function withActivitySelection(input: unknown): unknown {
	if (!input || typeof input !== "object") return input;
	const record = input as Record<string, unknown>;
	if (record.perActivityParticipantAll !== undefined) return record;
	const ids = record.perActivityParticipantActivityIds;
	return {
		...record,
		perActivityParticipantAll: !Array.isArray(ids) || ids.length === 0,
	};
}

export function parseCertificateSettings(input: unknown): CertificateSettings {
	const parsed = certificateSettingsSchema.safeParse(
		withActivitySelection(input ?? {}),
	);
	const data = parsed.success
		? parsed.data
		: certificateSettingsSchema.parse({});
	return {
		...data,
		roleMap: { ...DEFAULT_CERTIFICATE_ROLE_MAP, ...data.roleMap },
		perActivityParticipantAll: allActivitiesEmit(data),
	};
}

export function defaultCertificateSettings(): CertificateSettings {
	return parseCertificateSettings({});
}

export const CERTIFICATE_ISSUANCE_MODE_LABELS = {
	organizer: "A organização emite",
	on_demand: "O participante emite sob demanda",
} as const;

/** Rótulos da política de assinatura do certificado. */
export const CERTIFICATE_SIGNATURE_POLICY_LABELS = {
	none: "Sem coleta de assinatura",
	collect: "Coletar assinaturas, sem bloquear a emissão",
	required: "Exigir todas as assinaturas para emitir",
} as const;

export const CERTIFICATE_SIGNATURE_POLICY_HINTS = {
	none: "A biblioteca de assinaturas aceita imagens enviadas pelo painel.",
	collect:
		"Os convites são enviados, e a emissão não aguarda por eles. O certificado sai sem o bloco de assinatura até que ela seja registrada.",
	required:
		"A emissão fica bloqueada até que todos os convites pendentes sejam assinados. É o que impede publicar um certificado com assinaturas que ainda não existem.",
} as const;

/** Rótulos do card de configuração. */
export const CERTIFICATE_MODALITY_LABELS = {
	presencial: "Presencial",
	online: "Online",
	hibrido: "Híbrido",
} as const;

export const CERTIFICATE_ACTIVITY_LABELS = activityCategoryLabels;
