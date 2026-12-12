import { relations } from "drizzle-orm";
import { index, pgTable, text, uuid } from "drizzle-orm/pg-core";

import { instant } from "./columns";
import { project } from "./project";
import { user } from "./user";

/**
 * Assinaturas para certificados.
 * A imagem (PNG transparente, ideal) é enviada via storage e referenciada
 * pelos templates como elemento `signature` com `signatureId`.
 *
 * `origin` separa dois artefatos que não são a mesma coisa: `organizer` é um
 * PNG que a organização subiu (ninguém conferiu que a imagem é de quem diz
 * ser), `remote` é a assinatura que a própria pessoa deu pelo link privado,
 * com a trilha de evidências em `signature_requests`/`signature_evidence`. O
 * certificado imprime "assinado eletronicamente" só no segundo caso.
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
		/** `organizer` (upload no painel) | `remote` (coletada por link). */
		origin: text("origin").notNull().default("organizer"),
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
