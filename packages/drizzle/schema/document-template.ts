import { relations } from "drizzle-orm";
import {
	boolean,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	uniqueIndex,
	uuid,
} from "drizzle-orm/pg-core";

import { instant } from "./columns";
import { project } from "./project";
import { user } from "./user";

/**
 * Modelo de documento por evento (crachá ou certificado).
 *
 * `layout` é o rascunho editável; `version` só avança ao publicar. Cada
 * publicação vira uma linha imutável em `document_template_versions`, usada
 * pelo renderer e pelo cache de PDF.
 */
export const documentTemplate = pgTable(
	"document_templates",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		kind: text("kind").notNull(),
		scope: text("scope").notNull().default("event"),
		name: text("name").notNull(),
		layout: jsonb("layout").notNull().$type<unknown>(),
		version: integer("version").notNull().default(1),
		ready: boolean("ready").notNull().default(false),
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
		uniqueIndex("document_templates_project_kind_scope_unique").on(
			table.projectId,
			table.kind,
			table.scope,
		),
		index("document_templates_project_idx").on(table.projectId),
	],
);

export const documentTemplateVersion = pgTable(
	"document_template_versions",
	{
		templateId: uuid("template_id")
			.notNull()
			.references(() => documentTemplate.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		version: integer("version").notNull(),
		layout: jsonb("layout").notNull().$type<unknown>(),
		createdByUserId: uuid("created_by_user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		createdAt: instant("created_at").defaultNow().notNull(),
	},
	(table) => [primaryKey({ columns: [table.templateId, table.version] })],
);

export const documentTemplateRelations = relations(
	documentTemplate,
	({ one, many }) => ({
		project: one(project, {
			fields: [documentTemplate.projectId],
			references: [project.id],
		}),
		versions: many(documentTemplateVersion),
	}),
);

export const documentTemplateVersionRelations = relations(
	documentTemplateVersion,
	({ one }) => ({
		template: one(documentTemplate, {
			fields: [documentTemplateVersion.templateId],
			references: [documentTemplate.id],
		}),
	}),
);
