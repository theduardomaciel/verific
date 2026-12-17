import { z } from "@verific/zod";

/**
 * Modelo de certificado/crachá e snapshot imutável emitido.
 *
 * O layout é deliberadamente tolerante nesta primeira versão: o editor e o
 * renderer evoluem juntos, mas um layout já salvo nunca deve quebrar a
 * leitura do banco. A validação estrita fica na camada de edição/render.
 */

export const documentTemplateKindSchema = z.enum([
	"badge",
	"certificate_participant",
	"certificate_monitor",
	"certificate_speaker",
]);

export const documentTemplateScopeSchema = z.enum(["event", "activity"]);

export const certificateKindSchema = z.enum([
	"participant",
	"monitor",
	"speaker",
]);

export type CertificateKind = z.infer<typeof certificateKindSchema>;

export const certificateScopeSchema = z.enum(["event", "activity"]);

/**
 * Escopo do DOCUMENTO emitido. `reception` é uma parte como o por atividade: o
 * certificado cobre apenas as horas de presença no evento (o credenciamento),
 * com o texto do certificado do evento — a recepção não é uma atividade. O
 * modelo usado é o do evento, ver `templateScopeForIssueScope`.
 * `documentTemplate.scope` continua com dois valores.
 */
export const certificateIssueScopeSchema = z.enum([
	"event",
	"activity",
	"reception",
]);

export type CertificateIssueScope = z.infer<typeof certificateIssueScopeSchema>;

/** Id sintético da atividade de recepção dentro do snapshot. */
export const CERTIFICATE_RECEPTION_ACTIVITY_ID = "reception";

/**
 * Nome do documento que cobre só as horas de presença no evento. É o rótulo do
 * modelo, da linha em `{{activities}}` e da opção do titular.
 */
export const CERTIFICATE_RECEPTION_TITLE = "Participação no evento";

export function templateScopeForIssueScope(
	scope: CertificateIssueScope,
): z.infer<typeof certificateScopeSchema> {
	return scope === "activity" ? "activity" : "event";
}

/**
 * Crédito de recepção congelado no snapshot. `day` é o dia do evento
 * (`YYYY-MM-DD`), não um instante, para que a exibição não dependa do fuso.
 * Certificados emitidos antes deste campo têm `reception` vazio.
 */
export const certificateReceptionCreditSchema = z.object({
	day: z.string().min(1).max(10),
	minutes: z.number().int().min(0),
	reason: z.enum(["checkin", "attendance", "period"]),
	periodLabel: z.string().nullable().default(null),
});

export type CertificateReceptionCredit = z.infer<
	typeof certificateReceptionCreditSchema
>;

export const certificateSnapshotSchema = z.object({
	holderName: z.string().min(1),
	workloadMinutes: z.number().int().min(0),
	roleLabel: z.string().default(""),
	formFields: z
		.record(
			z.string(),
			z.object({
				label: z.string(),
				value: z.string(),
			}),
		)
		.default({}),
	activities: z
		.array(
			z.object({
				id: z.string(),
				title: z.string(),
				type: z.string(),
				dateStart: z.string(),
				dateEnd: z.string(),
				durationMinutes: z.number().int().min(0),
			}),
		)
		.default([]),
	/**
	 * Créditos de recepção que entraram no total. Vazio em certificados por
	 * atividade e em certificados emitidos antes desta versão.
	 */
	reception: z.array(certificateReceptionCreditSchema).default([]),
	event: z.object({
		name: z.string(),
		startDate: z.string(),
		endDate: z.string(),
		institution: z.string(),
		edition: z.string().nullable().default(null),
		acronym: z.string().nullable().default(null),
		modality: z.enum(["presencial", "online", "hibrido"]),
	}),
	overrides: z
		.object({
			holderName: z.string().optional(),
			activityTitle: z.string().optional(),
			rolePhrase: z.string().optional(),
			workloadMinutes: z.number().int().min(0).optional(),
		})
		.default({}),
});

export type CertificateSnapshot = z.infer<typeof certificateSnapshotSchema>;

/**
 * Como a arte (`image` e `signature`) ocupa a caixa do elemento.
 *
 * `contain` encaixa a arte inteira, sem corte nem distorção, e pode deixar
 * espaço sobrando na caixa; `cover` amplia até cobrir a caixa e corta o
 * excedente; `stretch` usa a caixa como molde e aceita a distorção. O canvas e
 * o PDF usam a mesma regra, então o que o editor mostra é o que sai no arquivo.
 */
export const certificateArtFitSchema = z.enum(["contain", "cover", "stretch"]);

export type CertificateArtFit = z.infer<typeof certificateArtFitSchema>;

export const certificateTemplateElementSchema = z.object({
	id: z.string().min(1),
	type: z.enum([
		"text",
		"dynamic_field",
		"qr",
		"verification_code",
		"image",
		"verification",
		"signature",
	]),
	enabled: z.boolean().default(true),
	/** Bloqueado: visível, mas não pode ser movido/editado. */
	locked: z.boolean().default(false),
	/** Frações da página (0..1), origem no topo-esquerdo. */
	x: z.number().min(0).max(1),
	y: z.number().min(0).max(1),
	w: z.number().min(0).max(1),
	h: z.number().min(0).max(1),
	align: z.enum(["left", "center", "right"]).default("left"),
	anchor: z.enum(["top", "bottom"]).default("top"),
	family: z.string().max(64).default("Poppins"),
	fontSizePt: z.number().min(4).max(144).default(12),
	minFontSizePt: z.number().min(4).max(144).default(8),
	weight: z.number().int().min(100).max(900).default(400),
	color: z
		.string()
		.regex(/^#[0-9A-Fa-f]{6}$/)
		.default("#111111"),
	/**
	 * Limite de linhas de textos fixos. Campos dinâmicos ignoram este valor:
	 * eles seguem o modo da caixa e o comportamento de overflow.
	 */
	maxLines: z.number().int().min(1).max(1000).nullable().default(null),
	/** Multiplicador de altura de linha (1.3 = padrao do PDF). */
	lineHeight: z.number().min(0.8).max(3).default(1.3),
	/** O que fazer quando o texto nao cabe no bloco. */
	overflow: z.enum(["ellipsis", "shrink"]).default("ellipsis"),
	/**
	 * fit = caixa fixa, texto quebra/reduz para caber.
	 * scale = redimensionar a caixa também escala a fonte.
	 * Em ambos, `overflow` define entre reduzir a fonte ou usar reticências.
	 */
	boxMode: z.enum(["fit", "scale"]).default("fit"),
	content: z.string().max(4000).default(""),
	field: z.string().max(120).optional(),
	imageUrl: z.string().optional(),
	/** Referência à assinatura da biblioteca (`event_signatures`). */
	signatureId: z.string().uuid().optional(),
	/**
	 * Contraste da arte (`image` e `signature`) contra o fundo do certificado.
	 *
	 * `normal` desenha a imagem como ela é; `invert` inverte o traço. Existe
	 * porque metade das artes de certificado é escura e a assinatura é tinta
	 * preta: sem isso, o traço some no fundo e o documento parece não assinado.
	 *
	 * A inversão acontece na hora de desenhar, no PDF — a imagem original
	 * continua intacta no storage, então o mesmo PNG serve num modelo claro e
	 * num escuro.
	 */
	tone: z.enum(["normal", "invert"]).default("normal"),
	/**
	 * Encaixe da arte na caixa. `contain` é o padrão porque uma assinatura ou um
	 * logo esticado lê como descuido: a proporção original vem antes de
	 * preencher o bloco, e quem quiser o bloco preenchido escolhe `cover` ou
	 * `stretch` no painel.
	 */
	fit: certificateArtFitSchema.default("contain"),
	/**
	 * Bloco de assinatura (`type: "signature"`).
	 *
	 * A imagem vem de `signatureId`; o resto é o que distingue uma assinatura
	 * coletada por link de um PNG que a organização subiu. Só a coletada imprime
	 * a linha "assinado eletronicamente": a outra não foi assinada, foi colada.
	 *
	 * A legenda sai desligada: em certificado com arte, o traço e a arte bastam,
	 * e texto impresso sobre o desenho da instituição é o organizador quem
	 * decide acrescentar.
	 */
	showSignerName: z.boolean().default(false),
	showSignerTitle: z.boolean().default(false),
	showSignerTimestamp: z.boolean().default(false),
	showSignerEvidence: z.boolean().default(false),
	message: z.string().max(1000).optional(),
	showQr: z.boolean().optional(),
	showCode: z.boolean().optional(),
	qrSizeMm: z.number().min(10).max(80).optional(),
	/** Canto do QR dentro do bloco de verificação. */
	qrCorner: z
		.enum(["bottom-right", "top-right", "bottom-left", "top-left"])
		.default("bottom-right"),
});

export type CertificateTemplateElement = z.infer<
	typeof certificateTemplateElementSchema
>;

export const certificateTemplateLayoutSchema = z.object({
	version: z.literal(1).default(1),
	page: z
		.object({
			size: z.enum(["a4", "letter"]).default("a4"),
			orientation: z.enum(["portrait", "landscape"]).default("landscape"),
		})
		.default({ size: "a4", orientation: "landscape" }),
	artworkUrl: z.string().default(""),
	artworkName: z.string().max(200).default(""),
	artworkPixels: z
		.object({
			w: z.number().int().positive(),
			h: z.number().int().positive(),
		})
		.nullable()
		.default(null),
	elements: z.array(certificateTemplateElementSchema).default([]),
});

export type CertificateTemplateLayout = z.infer<
	typeof certificateTemplateLayoutSchema
>;

export function parseCertificateTemplateLayout(
	input: unknown,
): CertificateTemplateLayout {
	const parsed = certificateTemplateLayoutSchema.safeParse(input ?? {});
	if (!parsed.success) return certificateTemplateLayoutSchema.parse({});

	// Campos dinâmicos (nome, carga, formulário…) não usam limite de linhas:
	// o modo da caixa e o overflow é que definem como o texto se ajusta.
	return {
		...parsed.data,
		elements: parsed.data.elements.map((element) =>
			element.type === "dynamic_field" && element.maxLines !== null
				? { ...element, maxLines: null }
				: element,
		),
	};
}

/** Mensagem inicial do bloco de verificacao (usada tambem como fallback). */
export const DEFAULT_VERIFICATION_MESSAGE =
	"Para verificar a validade deste certificado, acesse {{verification_url}} e insira o código abaixo.";
