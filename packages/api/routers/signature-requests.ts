import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { eq } from "@verific/drizzle/orm";
import { signatureRequest } from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import { requireProjectPermission } from "../lib/project-access";
import {
	notifySignatureReminder,
	notifySignatureRequested,
} from "../notifications/triggers";
import { limitSignatureInvite } from "../signatures/rate-limit";
import {
	createSignatureRequest,
	listSignatureRequests,
	resendSignatureRequest,
	revokeSignatureRequest,
} from "../signatures/requests";
import { buildSignatureToken } from "../signatures/tokens";
import { createTRPCRouter, protectedProcedure } from "../trpc";

/**
 * Convites de assinatura, do lado do organizador.
 *
 * Tudo exige `certificates.manage`, como o resto da biblioteca de assinaturas.
 * O lado público (sem sessão) fica em `signing.ts`.
 */

/** CPF completo, só dígitos, com conferência dos verificadores. */
const cpfSchema = z
	.string()
	.transform((value) => value.replace(/\D/g, ""))
	.refine((digits) => digits.length === 11, {
		message: "Informe os 11 dígitos do CPF.",
	})
	.refine(isValidCpf, { message: "CPF inválido." });

function isValidCpf(digits: string): boolean {
	if (digits.length !== 11 || /^(\d)\1{10}$/.test(digits)) return false;
	const check = (length: number) => {
		let sum = 0;
		for (let index = 0; index < length; index++) {
			sum += Number(digits[index]) * (length + 1 - index);
		}
		const rest = (sum * 10) % 11;
		return (rest === 10 ? 0 : rest) === Number(digits[length]);
	};
	return check(9) && check(10);
}

export const signatureRequestsRouter = createTRPCRouter({
	listSignatureRequests: protectedProcedure
		.input(z.object({ projectId: z.string().uuid() }))
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return listSignatureRequests(input.projectId);
		}),

	createSignatureRequest: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				signerName: z.string().trim().min(2).max(120),
				signerTitle: z.string().trim().max(120).optional(),
				signerEmail: z.email().max(320),
				signerCpf: cpfSchema.optional(),
				signerRole: z.string().trim().max(80).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const limited = await limitSignatureInvite(input.projectId);
			if (!limited.success) {
				throw new TRPCError({
					code: "TOO_MANY_REQUESTS",
					message:
						"Muitos convites criados em pouco tempo. Aguarde alguns minutos.",
				});
			}

			const created = await createSignatureRequest({
				projectId: input.projectId,
				signerName: input.signerName,
				signerTitle: input.signerTitle,
				signerEmail: input.signerEmail,
				signerCpf: input.signerCpf,
				signerRole: input.signerRole,
				actorUserId: ctx.session.user.id,
			});

			// Depois do commit: falha de e-mail não desfaz o convite.
			await notifySignatureRequested({
				eventId: input.projectId,
				requestId: created.id,
				to: created.signerEmail,
				tokenVersion: 0,
			});

			return created;
		}),

	resendSignatureRequest: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				requestId: z.string().uuid(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			await resendSignatureRequest({
				requestId: input.requestId,
				projectId: input.projectId,
				actorUserId: ctx.session.user.id,
			});
			const row = await loadRequestForNotify(input.requestId);
			if (row) {
				await notifySignatureRequested({
					eventId: input.projectId,
					requestId: row.id,
					to: row.signerEmail,
					tokenVersion: row.tokenVersion,
				});
			}
			return { resent: true };
		}),

	sendSignatureReminder: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				requestId: z.string().uuid(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const row = await loadRequestForNotify(input.requestId);
			if (!row || row.projectId !== input.projectId) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Convite de assinatura não encontrado.",
				});
			}
			await notifySignatureReminder({
				eventId: input.projectId,
				requestId: row.id,
				to: row.signerEmail,
				tokenVersion: row.tokenVersion,
			});
			return { sent: true };
		}),

	revokeSignatureRequest: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				requestId: z.string().uuid(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			await revokeSignatureRequest({
				requestId: input.requestId,
				projectId: input.projectId,
				actorUserId: ctx.session.user.id,
			});
			return { revoked: true };
		}),

	/**
	 * Link para o organizador copiar e mandar por outro canal.
	 *
	 * Devolve o token derivado. É o mesmo link do e-mail, então copiar não
	 * contorna a intransferibilidade: quem receber ainda precisa do código
	 * enviado para a caixa do signatário.
	 */
	getSignatureRequestLink: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				requestId: z.string().uuid(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const row = await loadRequestForNotify(input.requestId);
			if (!row || row.projectId !== input.projectId) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Convite de assinatura não encontrado.",
				});
			}
			return {
				token: buildSignatureToken({
					requestId: row.id,
					version: row.tokenVersion,
				}),
			};
		}),
});

async function loadRequestForNotify(requestId: string) {
	const rows = await db
		.select()
		.from(signatureRequest)
		.where(eq(signatureRequest.id, requestId));
	return rows[0] ?? null;
}
