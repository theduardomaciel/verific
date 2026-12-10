import { relations } from "drizzle-orm";
import {
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	uuid,
} from "drizzle-orm/pg-core";

import { instant } from "./columns";
import { eventCertificate } from "./event-certificate";
import { project } from "./project";
import { user } from "./user";

export const certificateExport = pgTable(
	"certificate_exports",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		projectId: uuid("project_id")
			.notNull()
			.references(() => project.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		createdByUserId: uuid("created_by_user_id").references(() => user.id, {
			onDelete: "set null",
			onUpdate: "cascade",
		}),
		status: text("status").notNull().default("queued"),
		filter: jsonb("filter")
			.$type<Record<string, unknown>>()
			.notNull()
			.default({}),
		total: integer("total").notNull().default(0),
		completed: integer("completed").notNull().default(0),
		failed: integer("failed").notNull().default(0),
		zipKey: text("zip_key"),
		error: text("error"),
		expiresAt: instant("expires_at"),
		createdAt: instant("created_at").defaultNow().notNull(),
		updatedAt: instant("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		index("certificate_exports_project_created_idx").on(
			table.projectId,
			table.createdAt,
		),
	],
);

export const certificateExportItem = pgTable(
	"certificate_export_items",
	{
		exportId: uuid("export_id")
			.notNull()
			.references(() => certificateExport.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		certificateId: uuid("certificate_id")
			.notNull()
			.references(() => eventCertificate.id, {
				onDelete: "cascade",
				onUpdate: "cascade",
			}),
		status: text("status").notNull().default("pending"),
		error: text("error"),
		updatedAt: instant("updated_at")
			.defaultNow()
			.notNull()
			.$onUpdate(() => new Date()),
	},
	(table) => [
		primaryKey({ columns: [table.exportId, table.certificateId] }),
		index("certificate_export_items_status_idx").on(
			table.exportId,
			table.status,
		),
	],
);

export const certificateExportRelations = relations(
	certificateExport,
	({ one, many }) => ({
		project: one(project, {
			fields: [certificateExport.projectId],
			references: [project.id],
		}),
		items: many(certificateExportItem),
	}),
);

export const certificateExportItemRelations = relations(
	certificateExportItem,
	({ one }) => ({
		export: one(certificateExport, {
			fields: [certificateExportItem.exportId],
			references: [certificateExport.id],
		}),
		certificate: one(eventCertificate, {
			fields: [certificateExportItem.certificateId],
			references: [eventCertificate.id],
		}),
	}),
);
