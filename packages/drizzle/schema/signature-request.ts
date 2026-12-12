import { relations, sql } from "drizzle-orm";
import {
	index,
	integer,
	jsonb,
	pgTable,
	text,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

import { instant } from "./columns";
import { eventSignature } from "./event-signature";
import { project } from "./project";
import { user } from "./user";

/**
 * Pedido de assinatura remota.
 *
 * Hoje uma assinatura é um PNG que a organização sobe (`event_signatures`) e
 * nada liga a imagem à pessoa que ela representa. Esta tabela é esse elo: uma
 * linha por pessoa convidada a assinar, com o token do link privado enviado por
 * e-mail e o rastro de quem assinou, quando e como se autenticou.
 *
 * O pedido concluído materializa uma linha em `event_signatures` — o editor de
 * modelos continua referenciando assinaturas por `signatureId` e nada muda ali.
 * Por isso o pedido não guarda a lista de modelos: o vínculo real é o elemento
 * `signature` do layout, e duplicá-lo aqui criaria duas verdades.
 *
 * Derivado, não guardado: o token é HMAC do id do pedido com a
 * `token_version`, então não há segredo em repouso e o link ainda pode ser
 * reconstruído para reenvio e para o "copiar link" do painel. Reenviar
 * incrementa a versão e mata o link anterior.
 */
export const SIGNATURE_REQUEST_STATUSES = [
	"pending",
	"sent",
	"viewed",
	"authenticated",
	"signed",
	"declined",
	"expired",
	"revoked",
] as const;

export type SignatureRequestStatus =
	(typeof SIGNATURE_REQUEST_STATUSES)[number];

/**
 * Estados em que o link ainda vale. É o predicado do índice único: a mesma
 * pessoa não pode ter dois convites vivos para o mesmo evento, mas depois de
 * assinar (ou recusar) pode ser convidada de novo.
 */
const LIVE_STATUSES = sql`status in ('pending', 'sent', 'viewed', 'authenticated')`;

export const signatureRequest = pgTable(
	"signature_requests",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		/** Quem assina. Nome e cargo são o que vai impresso no certificado. */
		signerName: text("signer_name").notNull(),
		signerTitle: text("signer_title"),
		/** Destino do link. Normalizado em minúsculas antes de gravar. */
		signerEmail: text("signer_email").notNull(),
		/** 11 dígitos, sem máscara. Opcional: nem toda instituição exige. */
		signerCpf: text("signer_cpf"),
		/** Preenchido quando o signatário já tem conta na plataforma. */
		signerUserId: uuid("signer_user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		/** `coordenacao` | `direcao` | `docente` | ... — rótulo livre por evento. */
		signerRole: text("signer_role"),
		status: text("status")
			.notNull()
			.default("pending")
			.$type<SignatureRequestStatus>(),
		/**
		 * Versão do token do link. O token é derivado, não sorteado (ver
		 * `packages/api/signatures/tokens.ts`), então o que invalida um link é
		 * incrementar esta coluna — é o que o "reenviar convite" faz. Nada de
		 * segredo em repouso e, ainda assim, o link antigo morre no reenvio.
		 */
		tokenVersion: integer("token_version").notNull().default(0),
		tokenExpiresAt: instant("token_expires_at"),
		/**
		 * Código de verificação, só como HMAC com o id do pedido como
		 * separador. O código em claro existe na memória do processo e no
		 * e-mail; depois do TTL o hash não vale mais nada.
		 */
		otpCodeHash: text("otp_code_hash"),
		otpExpiresAt: instant("otp_expires_at"),
		otpAttempts: integer("otp_attempts").notNull().default(0),
		/** Como o signatário se autenticou de fato, para o bloco do certificado. */
		authMethod: text("auth_method"),
		/**
		 * Instante em que o código foi conferido. Abre uma janela para assinar
		 * e é o que `submitSignature` exige: sem isso, um link que passou pelo
		 * OTP ficaria armado para sempre.
		 */
		authenticatedAt: instant("authenticated_at"),
		sentAt: instant("sent_at"),
		firstViewedAt: instant("first_viewed_at"),
		/** Impressão digital (IP + User-Agent) do primeiro acesso autenticado. */
		boundFingerprint: text("bound_fingerprint"),
		signedAt: instant("signed_at"),
		declinedAt: instant("declined_at"),
		declineReason: text("decline_reason"),
		/** A linha de `event_signatures` produzida quando o pedido conclui. */
		signatureId: uuid("signature_id").references(() => eventSignature.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		createdByUserId: uuid("created_by_user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		createdAt: instant("created_at").defaultNow().notNull(),
		updatedAt: instant("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("signature_requests_project_status_idx").on(
			table.projectId,
			table.status,
		),
		uniqueIndex("signature_requests_live_unique")
			.on(table.projectId, table.signerEmail)
			.where(LIVE_STATUSES),
	],
);

/**
 * Trilha de evidências do pedido, append-only e encadeada por hash.
 *
 * Cada linha guarda o hash da anterior: `hash = sha256(canônico(seq, type, ip,
 * ua, payload) + prevHash)`. O encadeamento torna a alteração de uma linha
 * antiga detectável *desde que* algum hash já tenha sido publicado — não é
 * prova criptográfica, porque o banco é nosso. A prova é o selo PAdES do
 * certificado. Isto aqui é o dossiê.
 *
 * Nunca há UPDATE nem DELETE: a linha nasce na mesma transação da mudança de
 * estado que ela descreve.
 */
export const signatureEvidence = pgTable(
	"signature_evidence",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		requestId: uuid("request_id")
			.notNull()
			.references(() => signatureRequest.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		seq: integer("seq").notNull(),
		type: text("type").notNull(),
		ip: text("ip"),
		userAgent: text("user_agent"),
		/** Só escalares não sensíveis e hashes. Nunca o token nem o OTP. */
		payload: jsonb("payload")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		prevHash: text("prev_hash").notNull(),
		hash: text("hash").notNull(),
		createdAt: instant("created_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("signature_evidence_request_seq_unique").on(
			table.requestId,
			table.seq,
		),
	],
);

/**
 * Passagem do celular para o computador (ou o contrário).
 *
 * O QR não carrega o token do pedido: um print da tela seria um credencial
 * transferível, exatamente o que o link não pode ser. O QR carrega um código
 * curto, de uso único e 120 s de vida, que transfere a *sessão*. O código de
 * verificação por e-mail continua obrigatório no celular — quem tirou a foto
 * da tela não ganha o direito de assinar.
 *
 * `deviceSecret` fica na memória do computador e não vai no QR; sem ele, o
 * polling não responde.
 */
export const SIGNATURE_HANDOFF_STATUSES = [
	"pending",
	"claimed",
	"consumed",
	"expired",
] as const;

export type SignatureHandoffStatus =
	(typeof SIGNATURE_HANDOFF_STATUSES)[number];

export const signatureHandoff = pgTable(
	"signature_handoffs",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		requestId: uuid("request_id")
			.notNull()
			.references(() => signatureRequest.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		codeHash: text("code_hash").notNull(),
		deviceSecretHash: text("device_secret_hash").notNull(),
		status: text("status")
			.notNull()
			.default("pending")
			.$type<SignatureHandoffStatus>(),
		expiresAt: instant("expires_at").notNull(),
		claimedAt: instant("claimed_at"),
		consumedAt: instant("consumed_at"),
		createdAt: instant("created_at").defaultNow().notNull(),
	},
	(table) => [
		uniqueIndex("signature_handoffs_code_hash_unique").on(table.codeHash),
		index("signature_handoffs_request_status_idx").on(
			table.requestId,
			table.status,
		),
	],
);

export const signatureRequestRelations = relations(
	signatureRequest,
	({ one, many }) => ({
		project: one(project, {
			fields: [signatureRequest.projectId],
			references: [project.id],
		}),
		signerUser: one(user, {
			fields: [signatureRequest.signerUserId],
			references: [user.id],
			relationName: "signature_request_signer",
		}),
		createdBy: one(user, {
			fields: [signatureRequest.createdByUserId],
			references: [user.id],
			relationName: "signature_request_created_by",
		}),
		signature: one(eventSignature, {
			fields: [signatureRequest.signatureId],
			references: [eventSignature.id],
		}),
		evidence: many(signatureEvidence),
		handoffs: many(signatureHandoff),
	}),
);

export const signatureEvidenceRelations = relations(
	signatureEvidence,
	({ one }) => ({
		request: one(signatureRequest, {
			fields: [signatureEvidence.requestId],
			references: [signatureRequest.id],
		}),
	}),
);

export const signatureHandoffRelations = relations(
	signatureHandoff,
	({ one }) => ({
		request: one(signatureRequest, {
			fields: [signatureHandoff.requestId],
			references: [signatureRequest.id],
		}),
	}),
);
