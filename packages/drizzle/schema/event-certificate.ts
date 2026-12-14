import { relations, sql } from "drizzle-orm";
import {
	index,
	integer,
	jsonb,
	pgTable,
	text,
	uniqueIndex,
	uuid,
	type AnyPgColumn,
} from "drizzle-orm/pg-core";

import { activity } from "./activity";
import { instant } from "./columns";
import { documentTemplate } from "./document-template";
import { participant } from "./participant";
import { project } from "./project";
import { user } from "./user";

import type { CertificateSnapshot } from "../certificate-template";

/**
 * Certificado emitido. O snapshot é imutável e contém tudo que o PDF
 * precisa; o template/versão ficam registrados para auditoria e cache.
 *
 * A unicidade entre certificados ativos é garantida por
 * (project, user, kind, scope, activity_key) com `revoked_at IS NULL`.
 * `activity_key` é `""` no escopo evento e o id da atividade no escopo
 * atividade — evita o problema de NULLs distintos em índices únicos.
 */
export const eventCertificate = pgTable(
	"event_certificates",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		userId: uuid("user_id")
			.notNull()
			.references(() => user.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		participantId: uuid("participant_id").references(() => participant.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		kind: text("kind").notNull(),
		scope: text("scope").notNull(),
		activityId: uuid("activity_id").references(() => activity.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		activityKey: text("activity_key").notNull().default(""),
		templateId: uuid("template_id")
			.notNull()
			.references(() => documentTemplate.id, {
				onDelete: "restrict",
				onUpdate: "cascade",
			}),
		templateVersion: integer("template_version").notNull(),
		snapshot: jsonb("snapshot").notNull().$type<CertificateSnapshot>(),
		code: text("code").notNull().unique(),
		/**
		 * Quem disparou a emissão: `organizer` (painel) ou `self` (o próprio
		 * titular, no modo sob demanda). `issued_by_user_id` não distingue os
		 * dois casos quando a organização emite para si mesma.
		 */
		origin: text("origin").notNull().default("organizer"),
		issuedAt: instant("issued_at").defaultNow().notNull(),
		issuedByUserId: uuid("issued_by_user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		issuanceBatchId: uuid("issuance_batch_id").notNull(),
		revokedAt: instant("revoked_at"),
		revokedReason: text("revoked_reason"),
		supersededByCertificateId: uuid(
			"superseded_by_certificate_id",
		).references((): AnyPgColumn => eventCertificate.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		pdfKey: text("pdf_key"),
		pdfRenderedAt: instant("pdf_rendered_at"),
		/**
		 * Selo digital do PDF. Depois que `sealed_at` existe, os bytes estão
		 * congelados: `pdf_key` nunca é reescrito. `pdf_sha256` é o que a
		 * verificação pública recalcula e o que o termo de assinaturas
		 * compromete. `seal_kind` guarda o nível que de fato foi obtido
		 * (`B-B`, `B-T`, `B-LT`) — a página nunca promete mais do que isso.
		 */
		pdfSha256: text("pdf_sha256"),
		sealedAt: instant("sealed_at"),
		sealKind: text("seal_kind"),
		sealWarnings: jsonb("seal_warnings")
			.$type<Array<{ code: string; message: string }>>()
			.notNull()
			.default([]),
		createdAt: instant("created_at").defaultNow().notNull(),
		updatedAt: instant("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		uniqueIndex("event_certificates_active_unique")
			.on(
				table.projectId,
				table.userId,
				table.kind,
				table.scope,
				table.activityKey,
			)
			.where(sql`${table.revokedAt} is null`),
		index("event_certificates_project_user_idx").on(
			table.projectId,
			table.userId,
		),
		index("event_certificates_batch_idx").on(table.issuanceBatchId),
		index("event_certificates_code_idx").on(table.code),
	],
);

export const eventCertificateRelations = relations(
	eventCertificate,
	({ one }) => ({
		project: one(project, {
			fields: [eventCertificate.projectId],
			references: [project.id],
		}),
		user: one(user, {
			fields: [eventCertificate.userId],
			references: [user.id],
		}),
		activity: one(activity, {
			fields: [eventCertificate.activityId],
			references: [activity.id],
		}),
		template: one(documentTemplate, {
			fields: [eventCertificate.templateId],
			references: [documentTemplate.id],
		}),
	}),
);
