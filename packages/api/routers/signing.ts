import { db } from "@verific/drizzle";
import { eq } from "@verific/drizzle/orm";
import { signatureRequest } from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import {
	notifySignatureCompleted,
	notifySignatureOtp,
} from "../notifications/triggers";
import {
	claimHandoff,
	consumeHandoffs,
	createHandoff,
	pollHandoff,
} from "../signatures/handoff";
import { loadProjectOwnerEmail } from "../signatures/requests";
import {
	declineSignature,
	requestSignatureOtp,
	resolveSigningView,
	submitSignature,
	verifySignatureOtp,
} from "../signatures/signing";
import { createTRPCRouter, publicProcedure } from "../trpc";

/**
 * Fluxo público de assinatura — **sem sessão**.
 *
 * O que autoriza cada passo não é um cookie: é o token do link (derivado por
 * HMAC) somado ao estado do pedido. Nenhuma procedure aqui aceita `projectId`
 * do cliente; o evento vem do pedido, que por sua vez veio do token.
 *
 * As mutations só avançam estado por POST, nunca por GET — gateways de e-mail
 * buscam todo link da mensagem antes de entregar, e um `GET` que assinasse
 * produziria assinaturas que ninguém deu.
 */

const tokenSchema = z.string().min(8).max(200);

/** Origem do acesso, vinda do contexto HTTP (ver `clientRequestMeta`). */
function requestContext(ctx: {
	ip?: string | null;
	userAgent?: string | null;
}) {
	return { ip: ctx.ip ?? null, userAgent: ctx.userAgent ?? null };
}

export const signingRouter = createTRPCRouter({
	/** Leitura da página. Não avança a máquina de estados. */
	getSigningView: publicProcedure
		.input(z.object({ token: tokenSchema }))
		.query(async ({ input, ctx }) => {
			return resolveSigningView(input.token, requestContext(ctx));
		}),

	/** Emite o código e dispara o e-mail. */
	requestSignatureOtp: publicProcedure
		.input(z.object({ token: tokenSchema }))
		.mutation(async ({ input, ctx }) => {
			const issued = await requestSignatureOtp(
				input.token,
				requestContext(ctx),
			);
			const row = await loadRequestProject(issued.requestId);
			if (row) {
				await notifySignatureOtp({
					eventId: row.projectId,
					requestId: issued.requestId,
					to: row.signerEmail,
					code: issued.code,
					expiresAt: issued.expiresAt,
				});
			}
			return {
				emailMasked: issued.emailMasked,
				expiresAt: issued.expiresAt,
			};
		}),

	verifySignatureOtp: publicProcedure
		.input(
			z.object({
				token: tokenSchema,
				code: z
					.string()
					.trim()
					.regex(/^\d{6}$/, "Informe os 6 dígitos do código."),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			return verifySignatureOtp(
				input.token,
				input.code,
				requestContext(ctx),
			);
		}),

	submitSignature: publicProcedure
		.input(
			z.object({
				token: tokenSchema,
				imageDataUrl: z.string().min(64).max(6_000_000),
				consent: z.literal(true),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const result = await submitSignature({
				token: input.token,
				imageDataUrl: input.imageDataUrl,
				consent: input.consent,
				...requestContext(ctx),
			});
			// Concluir consome a passagem para o celular e avisa a organização.
			await consumeHandoffs(result.requestId).catch(() => null);
			const ownerEmail = await loadProjectOwnerEmail(result.projectId);
			if (ownerEmail) {
				await notifySignatureCompleted({
					eventId: result.projectId,
					requestId: result.requestId,
					to: ownerEmail,
				});
			}
			return { signed: true };
		}),

	declineSignature: publicProcedure
		.input(
			z.object({
				token: tokenSchema,
				reason: z.string().trim().max(500).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await declineSignature({
				token: input.token,
				reason: input.reason,
				context: requestContext(ctx),
			});
			return { declined: true };
		}),

	/** Gera o código do QR para continuar no celular. */
	createSignatureHandoff: publicProcedure
		.input(z.object({ token: tokenSchema }))
		.mutation(async ({ input, ctx }) => {
			return createHandoff({
				token: input.token,
				...requestContext(ctx),
			});
		}),

	/** O computador acompanha o estado com o `deviceSecret`. */
	pollSignatureHandoff: publicProcedure
		.input(
			z.object({
				handoffId: z.string().uuid(),
				deviceSecret: z.string().min(20).max(200),
			}),
		)
		.query(async ({ input }) => {
			return pollHandoff(input);
		}),

	/** O celular reivindica o código e recebe o token do pedido. */
	claimSignatureHandoff: publicProcedure
		.input(z.object({ code: z.string().trim().min(6).max(12) }))
		.mutation(async ({ input, ctx }) => {
			return claimHandoff({
				code: input.code,
				...requestContext(ctx),
			});
		}),
});

async function loadRequestProject(requestId: string) {
	const rows = await db
		.select({
			projectId: signatureRequest.projectId,
			signerEmail: signatureRequest.signerEmail,
		})
		.from(signatureRequest)
		.where(eq(signatureRequest.id, requestId));
	return rows[0] ?? null;
}
