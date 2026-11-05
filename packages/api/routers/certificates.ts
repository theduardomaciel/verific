import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import {
	certificateSettingsSchema,
	parseCertificateSettings,
} from "@verific/drizzle/certificate-settings";
import {
	certificateKindSchema,
	certificateScopeSchema,
} from "@verific/drizzle/certificate-template";
import { and, desc, eq, isNull } from "@verific/drizzle/orm";
import { eventCertificate, project } from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import { buildCertificateCandidates } from "../certificates/candidates";
import {
	normalizeCertificateCode,
	groupCertificateCode,
} from "../certificates/codes";
import {
	issueCertificates as issueCertificatesImpl,
	revokeCertificate as revokeCertificateImpl,
} from "../certificates/issue";
import { maskCertificateName } from "../certificates/public";
import { recordEvent } from "../lib/event-log";
import { requireProjectPermission } from "../lib/project-access";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";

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

	getCertificateIssuancePreview: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateScopeSchema,
				activityId: z.uuid().optional().nullable(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const preview = await buildCertificateCandidates({
				eventId: input.projectId,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId,
			});
			return preview;
		}),

	issueCertificates: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateScopeSchema,
				activityId: z.uuid().optional().nullable(),
				rows: z
					.array(
						z.object({
							userId: z.uuid(),
							holderName: z
								.string()
								.trim()
								.min(1)
								.max(240)
								.optional(),
							workloadMinutes: z.number().int().min(0).optional(),
							roleLabel: z.string().trim().max(80).optional(),
							activityTitle: z
								.string()
								.trim()
								.max(240)
								.optional(),
						}),
					)
					.min(1)
					.max(2000),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			if (input.scope === "activity" && !input.activityId) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Atividade obrigatória no escopo por atividade.",
				});
			}
			return issueCertificatesImpl({
				projectId: input.projectId,
				actorUserId: ctx.session.user.id,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId,
				rows: input.rows,
			});
		}),

	listCertificateActivities: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return db.query.activity.findMany({
				where: eq(project.id, input.projectId),
				columns: {
					id: true,
					name: true,
					category: true,
					workload: true,
				},
				with: {
					sessions: {
						columns: { id: true, startsAt: true, endsAt: true },
					},
				},
				orderBy: (row, { asc }) => [asc(row.name)],
			});
		}),

	listCertificates: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema.optional(),
				scope: certificateScopeSchema.optional(),
				activityId: z.uuid().optional(),
				limit: z.number().int().min(1).max(1000).default(500),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return db.query.eventCertificate.findMany({
				where: and(
					eq(eventCertificate.projectId, input.projectId),
					input.kind
						? eq(eventCertificate.kind, input.kind)
						: undefined,
					input.scope
						? eq(eventCertificate.scope, input.scope)
						: undefined,
					input.activityId
						? eq(eventCertificate.activityId, input.activityId)
						: undefined,
				),
				with: {
					user: { columns: { id: true, name: true } },
					activity: { columns: { id: true, name: true } },
				},
				orderBy: desc(eventCertificate.issuedAt),
				limit: input.limit,
			});
		}),

	getMyCertificates: protectedProcedure.query(async ({ ctx }) => {
		return db.query.eventCertificate.findMany({
			where: and(
				eq(eventCertificate.userId, ctx.session.user.id),
				isNull(eventCertificate.revokedAt),
			),
			with: {
				project: {
					columns: {
						id: true,
						name: true,
						url: true,
						startDate: true,
						endDate: true,
					},
				},
				activity: { columns: { id: true, name: true } },
			},
			orderBy: desc(eventCertificate.issuedAt),
		});
	}),

	revokeCertificate: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				certificateId: z.uuid(),
				reason: z.string().trim().min(3).max(500),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return revokeCertificateImpl({
				projectId: input.projectId,
				certificateId: input.certificateId,
				actorUserId: ctx.session.user.id,
				reason: input.reason,
			});
		}),

	getPublicCertificateByCode: publicProcedure
		.input(z.object({ code: z.string().trim().max(80) }))
		.query(async ({ input }) => {
			const normalized = normalizeCertificateCode(input.code);
			if (!normalized) return { status: "invalid" as const };

			const row = await db.query.eventCertificate.findFirst({
				where: eq(eventCertificate.code, normalized),
				with: {
					user: { columns: { name: true } },
					project: {
						columns: {
							name: true,
							startDate: true,
							endDate: true,
							certificateSettings: true,
						},
					},
					activity: { columns: { name: true } },
				},
			});
			if (!row) return { status: "invalid" as const };

			const settings = parseCertificateSettings(
				row.project.certificateSettings,
			);
			const allowedFields = new Set(
				settings.publicPage.allowedFormFieldKeys,
			);
			const formFields = Object.fromEntries(
				Object.entries(row.snapshot.formFields).filter(([key]) =>
					allowedFields.has(key),
				),
			);

			let supersededByCode: string | null = null;
			if (row.supersededByCertificateId) {
				const newer = await db.query.eventCertificate.findFirst({
					where: eq(
						eventCertificate.id,
						row.supersededByCertificateId,
					),
					columns: { code: true },
				});
				supersededByCode = newer?.code
					? groupCertificateCode(newer.code)
					: null;
			}

			const holderName =
				settings.publicPage.nameMode === "masked"
					? maskCertificateName(row.snapshot.holderName)
					: row.snapshot.holderName;

			return {
				status: row.revokedAt
					? row.supersededByCertificateId
						? ("superseded" as const)
						: ("revoked" as const)
					: ("valid" as const),
				code: groupCertificateCode(normalized),
				holderName,
				roleLabel: row.snapshot.roleLabel,
				activityTitle:
					row.snapshot.activities[0]?.title ??
					row.activity?.name ??
					null,
				workloadMinutes: row.snapshot.workloadMinutes,
				issuedAt: row.issuedAt.toISOString(),
				event: {
					name: row.project.name,
					startDate: row.project.startDate.toISOString(),
					endDate: row.project.endDate.toISOString(),
					institution: settings.issuer.institution,
				},
				formFields,
				supersededByCode,
			};
		}),
});
