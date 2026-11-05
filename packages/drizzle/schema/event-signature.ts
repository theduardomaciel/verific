import { relations } from "drizzle-orm";
import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { instant } from "./columns";
import { project } from "./project";
import { user } from "./user";

/**
 * Assinaturas de organizadores para certificados.
 * A imagem (PNG transparente, ideal) é enviada via storage e referenciada
 * pelos templates como elemento `image` com `signatureId`.
 */
export const eventSignature = pgTable(
	"event_signatures",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		name: text("name").notNull(),
		title: text("title"),
		imageUrl: text("image_url").notNull(),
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
	(table) => [index("event_signatures_project_idx").on(table.projectId)],
);

export const eventSignatureRelations = relations(eventSignature, ({ one }) => ({
	project: one(project, {
		fields: [eventSignature.projectId],
		references: [project.id],
	}),
}));
