import { db } from "@verific/drizzle";
import {
	certificateSettingsSchema,
	parseCertificateSettings,
} from "@verific/drizzle/certificate-settings";
import { eq } from "@verific/drizzle/orm";
import { project } from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import { recordEvent } from "../lib/event-log";
import { requireProjectPermission } from "../lib/project-access";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const certificatesRouter = createTRPCRouter({
	getCertificateSettings: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.query(async ({ input, ctx }) => {
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return {
				settings: parseCertificateSettings(row.certificateSettings),
			};
		}),

	updateCertificateSettings: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				settings: certificateSettingsSchema,
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);

			await db.transaction(async (tx) => {
				await tx
					.update(project)
					.set({ certificateSettings: input.settings })
					.where(eq(project.id, input.projectId));
				await recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.settings_changed",
					metadata: {
						receptionMode: input.settings.reception.mode,
						minimumWorkloadEnabled:
							input.settings.minimumWorkload.enabled,
						speakerMode: input.settings.speakerMode,
						monitorMode: input.settings.monitorMode,
					},
				});
			});

			return { settings: input.settings };
		}),
});
