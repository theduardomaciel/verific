import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { and, eq } from "@verific/drizzle/orm";
import { eventSignature } from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import { readableSignatureUrl } from "../certificates/signature-art";
import { recordEvent } from "../lib/event-log";
import { requireProjectPermission } from "../lib/project-access";
import { storage } from "../lib/storage";
import { createTRPCRouter, protectedProcedure } from "../trpc";

export const signaturesRouter = createTRPCRouter({
	listSignatures: protectedProcedure
		.input(z.object({ projectId: z.string().uuid() }))
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const rows = await db.query.eventSignature.findMany({
				where: eq(eventSignature.projectId, input.projectId),
				orderBy: (row, { asc }) => [asc(row.name)],
			});
			// `imageUrl` guarda a chave do objeto. A biblioteca continua abrindo
			// o endereço assinado: `SignatureArt` pinta a chapa da miniatura e
			// mistura o que veio no arquivo. O editor usa `artUrl`, que entrega
			// o desenho como ele é impresso, sem o fundo chapado — e o `v`
			// acompanha a linha para o cache cair quando a imagem é trocada.
			return Promise.all(
				rows.map(async (row) => ({
					...row,
					previewUrl:
						(await readableSignatureUrl(row.imageUrl, 3600)) ??
						row.imageUrl,
					artUrl: storage.extractKey(row.imageUrl)
						? `/api/signatures/${row.id}/art?v=${row.updatedAt.getTime()}`
						: row.imageUrl,
				})),
			);
		}),

	createSignature: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				name: z.string().trim().min(1).max(120),
				title: z.string().trim().max(120).optional(),
				imageUrl: z.string().url().max(2048),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const [created] = await db
				.insert(eventSignature)
				.values({
					projectId: input.projectId,
					name: input.name,
					title: input.title || null,
					imageUrl: input.imageUrl,
					createdByUserId: ctx.session.user.id,
				})
				.returning();
			if (!created) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "Não foi possível salvar a assinatura.",
				});
			}
			await db.transaction(async (tx) => {
				await recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.signature_created",
					metadata: { signatureId: created.id, name: input.name },
				});
			});
			return created;
		}),

	updateSignature: protectedProcedure
		.input(
			z.object({
				signatureId: z.string().uuid(),
				name: z.string().trim().min(1).max(120).optional(),
				title: z.string().trim().max(120).nullable().optional(),
				imageUrl: z.string().url().max(2048).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const existing = await db.query.eventSignature.findFirst({
				where: eq(eventSignature.id, input.signatureId),
			});
			if (!existing) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Assinatura não encontrada.",
				});
			}
			await requireProjectPermission(
				existing.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const oldKey = storage.extractKey(existing.imageUrl);
			const [updated] = await db
				.update(eventSignature)
				.set({
					...(input.name ? { name: input.name } : {}),
					...(input.title !== undefined
						? { title: input.title || null }
						: {}),
					...(input.imageUrl ? { imageUrl: input.imageUrl } : {}),
				})
				.where(eq(eventSignature.id, input.signatureId))
				.returning();
			if (input.imageUrl && oldKey && oldKey !== input.imageUrl) {
				const newKey = storage.extractKey(input.imageUrl);
				if (newKey && newKey !== oldKey) {
					void storage.deleteObject(oldKey).catch(() => null);
				}
			}
			return updated;
		}),

	deleteSignature: protectedProcedure
		.input(z.object({ signatureId: z.string().uuid() }))
		.mutation(async ({ input, ctx }) => {
			const existing = await db.query.eventSignature.findFirst({
				where: eq(eventSignature.id, input.signatureId),
			});
			if (!existing) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Assinatura não encontrada.",
				});
			}
			await requireProjectPermission(
				existing.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			await db
				.delete(eventSignature)
				.where(
					and(
						eq(eventSignature.id, input.signatureId),
						eq(eventSignature.projectId, existing.projectId),
					),
				);
			const key = storage.extractKey(existing.imageUrl);
			if (key) void storage.deleteObject(key).catch(() => null);
			return { deleted: true };
		}),
});
