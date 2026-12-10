import { relations, sql } from "drizzle-orm";
import { index, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";

import { activity } from "./activity";
import { instant } from "./columns";
import { participant } from "./participant";
import { project } from "./project";
import { user } from "./user";

/**
 * Pedido de revisão da carga horária feito pelo participante.
 *
 * A carga sai da presença registrada, então quem acha que uma atividade ficou
 * de fora (ou que as horas estão erradas) não tem como corrigir sozinho: abre
 * um pedido e a organização olha. O pedido não altera nada — é uma fila de
 * trabalho, e o que muda a carga continua sendo a presença.
 *
 * Um pedido aberto por (participante, atividade) — a atividade vazia conta
 * como um pedido geral do evento, e `coalesce` no índice é o que impede dois
 * abertos ao mesmo tempo, já que NULLs não colidem em índice único.
 */
export const certificateRequest = pgTable(
	"certificate_requests",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		participantId: uuid("participant_id")
			.notNull()
			.references(() => participant.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		/** Quem abriu. `set null` para o pedido sobreviver à conta. */
		userId: uuid("user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		activityId: uuid("activity_id").references(() => activity.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		/** `missing_activity` | `wrong_hours` | `other`. */
		reason: text("reason").notNull(),
		message: text("message"),
		/** `open` | `resolved` | `dismissed`. */
		status: text("status").notNull().default("open"),
		createdAt: instant("created_at").defaultNow().notNull(),
		resolvedAt: instant("resolved_at"),
		resolvedByUserId: uuid("resolved_by_user_id").references(
			() => user.id,
			{
				onDelete: "set null",
				onUpdate: "cascade",
			},
		),
	},
	(table) => [
		index("certificate_requests_project_status_idx").on(
			table.projectId,
			table.status,
		),
		uniqueIndex("certificate_requests_open_unique")
			.on(
				table.projectId,
				table.participantId,
				sql`coalesce(${table.activityId}::text, '')`,
			)
			.where(sql`${table.status} = 'open'`),
	],
);

export const certificateRequestRelations = relations(
	certificateRequest,
	({ one }) => ({
		project: one(project, {
			fields: [certificateRequest.projectId],
			references: [project.id],
		}),
		participant: one(participant, {
			fields: [certificateRequest.participantId],
			references: [participant.id],
		}),
		user: one(user, {
			fields: [certificateRequest.userId],
			references: [user.id],
			relationName: "certificate_request_user",
		}),
		activity: one(activity, {
			fields: [certificateRequest.activityId],
			references: [activity.id],
		}),
		resolvedBy: one(user, {
			fields: [certificateRequest.resolvedByUserId],
			references: [user.id],
			relationName: "certificate_request_resolved_by",
		}),
	}),
);
