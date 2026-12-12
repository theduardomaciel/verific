import { TRPCError } from "@trpc/server";

import { db } from "@verific/drizzle";
import { and, eq, isNull } from "@verific/drizzle/orm";
import {
	eventSignature,
	signatureRequest,
	type SignatureRequestStatus,
} from "@verific/drizzle/schema";

import { recordEvent } from "../lib/event-log";
import { storage } from "../lib/storage";
import { CaptureError, storeCapture } from "./capture";
import { appendEvidence } from "./evidence";
import { AUTH_WINDOW_MS, checkSignatureOtp, issueOtp } from "./otp";
import {
	limitSignatureAttempt,
	limitSignatureOtp,
	limitSignatureSubmit,
	limitSignatureView,
} from "./rate-limit";
import { isLiveStatus } from "./requests";
import {
	deviceFingerprint,
	isSignatureTokenValid,
	maskCpf,
	maskEmail,
	parseSignatureToken,
	tokenFingerprint,
} from "./tokens";

/**
 * Lado público: o signatário, sem conta, abrindo o link do e-mail.
 *
 * A página inteira é não autenticada, então cada etapa revalida o token do
 * zero. Não há sessão: o que autoriza assinar é o estado do pedido
 * (`authenticated` + janela aberta + impressão digital do aparelho), nunca um
 * cookie que alguém poderia plantar.
 */

export interface SigningRequestContext {
	ip?: string | null;
	userAgent?: string | null;
}

export type SigningState =
	| "link"
	| "authenticated"
	| "signed"
	| "declined"
	| "expired"
	| "revoked"
	| "invalid";

export interface SigningView {
	state: SigningState;
	signerName: string;
	signerTitle: string | null;
	signerRole: string | null;
	emailMasked: string;
	cpfMasked: string | null;
	eventName: string;
	institution: string;
	expiresAt: string | null;
	authMethod: string | null;
	signedAt: string | null;
	declineReason: string | null;
}

/** View neutra: o mesmo que um token inválido devolve. */
function invalidView(): SigningView {
	return {
		state: "invalid",
		signerName: "",
		signerTitle: null,
		signerRole: null,
		emailMasked: "",
		cpfMasked: null,
		eventName: "",
		institution: "",
		expiresAt: null,
		authMethod: null,
		signedAt: null,
		declineReason: null,
	};
}

function stateForStatus(
	status: SignatureRequestStatus,
	expiresAt: Date | null,
	authenticatedAt: Date | null,
	now: Date,
): SigningState {
	if (status === "signed") return "signed";
	if (status === "declined") return "declined";
	if (status === "revoked") return "revoked";
	if (status === "expired") return "expired";
	if (expiresAt && expiresAt.getTime() <= now.getTime()) return "expired";
	if (
		status === "authenticated" &&
		authenticatedAt &&
		now.getTime() - authenticatedAt.getTime() <= AUTH_WINDOW_MS
	) {
		return "authenticated";
	}
	return "link";
}

/**
 * Leitura da página. **Não** mexe na máquina de estados: um gateway de e-mail
 * corporativo faz `GET` em todo link da mensagem antes de entregar, e se abrir
 * a página avançasse o pedido, o link chegaria "usado" para o signatário.
 *
 * O único efeito é `firstViewedAt` / evidência `link_viewed`, que é informação
 * para o painel e não autoriza nada.
 */
export async function resolveSigningView(
	token: string,
	ctx: SigningRequestContext,
): Promise<SigningView> {
	const view = invalidView();
	const parsed = parseSignatureToken(token);
	if (!parsed) return view;

	await limitSignatureView(ctx.ip ?? "unknown");

	const row = await db.query.signatureRequest.findFirst({
		where: eq(signatureRequest.id, parsed.requestId),
		with: {
			project: {
				columns: { name: true, isArchived: true },
			},
		},
	});
	if (!row) return view;
	if (!isSignatureTokenValid(token, row)) return view;

	const now = new Date();
	const state = stateForStatus(
		row.status,
		row.tokenExpiresAt,
		row.authenticatedAt,
		now,
	);

	// Primeira abertura de um convite vivo: registra uma vez, não a cada load.
	if (isLiveStatus(row.status) && !row.firstViewedAt && state === "link") {
		await db.transaction(async (tx) => {
			await tx
				.update(signatureRequest)
				.set({
					firstViewedAt: now,
					// `pending` nunca acontece na prática (nasce `sent`), mas se
					// acontecer o painel não deve mostrar "enviado" sem abertura.
					...(row.status === "pending"
						? { status: "viewed" as const }
						: {}),
				})
				.where(
					and(
						eq(signatureRequest.id, row.id),
						// Condição de corrida: se outra requisição já marcou a
						// primeira abertura, esta não sobrescreve nem duplica a
						// evidência.
						isNull(signatureRequest.firstViewedAt),
					),
				);
			await appendEvidence(tx, {
				requestId: row.id,
				type: "link_viewed",
				ip: ctx.ip,
				userAgent: ctx.userAgent,
				payload: { token: tokenFingerprint(token) },
			});
		});
	}

	return {
		state,
		signerName: row.signerName,
		signerTitle: row.signerTitle,
		signerRole: row.signerRole,
		emailMasked: maskEmail(row.signerEmail),
		cpfMasked: maskCpf(row.signerCpf),
		eventName: row.project?.name ?? "",
		institution: "",
		expiresAt: row.tokenExpiresAt?.toISOString() ?? null,
		authMethod: row.authMethod,
		signedAt: row.signedAt?.toISOString() ?? null,
		declineReason: row.declineReason,
	};
}

export interface RequestOtpResult {
	emailMasked: string;
	expiresAt: Date;
	requestId: string;
	/** Código em claro para o envio. Nunca persistido. */
	code: string;
}

/**
 * Emite o código e devolve o que o e-mail precisa.
 *
 * O código em claro sai daqui **uma vez**, como payload do envio, e nunca é
 * gravado: o banco guarda só o HMAC. Quem chama usa `sendNotificationNow`, e
 * depois desse envio nem o painel nem um retry agendado conseguem reenviar o
 * mesmo número. Quem perdeu o e-mail pede outro código.
 */
export async function requestSignatureOtp(
	token: string,
	ctx: SigningRequestContext,
): Promise<RequestOtpResult> {
	const parsed = parseSignatureToken(token);
	if (!parsed) throw invalidLink();
	const limited = await limitSignatureOtp(
		parsed.requestId,
		ctx.ip ?? "unknown",
	);
	if (!limited.success) {
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			message:
				"Muitos códigos pedidos em pouco tempo. Aguarde alguns minutos e tente de novo.",
		});
	}

	const row = await loadLiveRequest(parsed.requestId, token);
	const otp = issueOtp(row.id);
	const expiresAt = otp.expiresAt;

	await db.transaction(async (tx) => {
		await tx
			.update(signatureRequest)
			.set({
				otpCodeHash: otp.hash,
				otpExpiresAt: expiresAt,
				otpAttempts: 0,
				// Pedir um código novo recomeça a autenticação.
				authenticatedAt: null,
				boundFingerprint: null,
				status: row.status === "pending" ? "sent" : row.status,
			})
			.where(eq(signatureRequest.id, row.id));
		await appendEvidence(tx, {
			requestId: row.id,
			type: "otp_requested",
			ip: ctx.ip,
			userAgent: ctx.userAgent,
			payload: { expiresAt: expiresAt.toISOString() },
		});
	});

	return {
		emailMasked: maskEmail(row.signerEmail),
		expiresAt,
		requestId: row.id,
		code: otp.code,
	};
}

/**
 * Confere o código. Ao acertar, o pedido vira `authenticated` e a impressão
 * digital do aparelho é amarrada.
 */
export async function verifySignatureOtp(
	token: string,
	code: string,
	ctx: SigningRequestContext,
): Promise<{ ok: true }> {
	const parsed = parseSignatureToken(token);
	if (!parsed) throw invalidLink();
	const limited = await limitSignatureAttempt(parsed.requestId);
	if (!limited.success) {
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			message: "Muitas tentativas. Aguarde e peça um código novo.",
		});
	}

	const fingerprint = deviceFingerprint(ctx);

	return db.transaction(async (tx) => {
		const row = await tx.query.signatureRequest.findFirst({
			where: eq(signatureRequest.id, parsed.requestId),
		});
		if (
			!row ||
			!isSignatureTokenValid(token, row) ||
			!isLiveStatus(row.status)
		) {
			throw invalidLink();
		}

		const check = checkSignatureOtp({
			requestId: row.id,
			storedHash: row.otpCodeHash,
			expiresAt: row.otpExpiresAt,
			attempts: row.otpAttempts,
			code,
		});

		if (!check.ok) {
			await tx
				.update(signatureRequest)
				.set({ otpAttempts: row.otpAttempts + 1 })
				.where(eq(signatureRequest.id, row.id));
			await appendEvidence(tx, {
				requestId: row.id,
				type: "otp_failed",
				ip: ctx.ip,
				userAgent: ctx.userAgent,
				payload: { reason: check.reason },
			});
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: otpFailureMessage(check.reason),
			});
		}

		const now = new Date();
		// Primeiro acesso autenticado amarra o aparelho; um acesso posterior de
		// outra impressão digital é registrado, mas não bloqueado na hora —
		// rede móvel troca de IP no meio de uma assinatura legítima.
		if (row.boundFingerprint && row.boundFingerprint !== fingerprint) {
			await appendEvidence(tx, {
				requestId: row.id,
				type: "fingerprint_changed",
				ip: ctx.ip,
				userAgent: ctx.userAgent,
				payload: { previous: row.boundFingerprint.slice(0, 12) },
			});
		}

		await tx
			.update(signatureRequest)
			.set({
				status: "authenticated",
				authenticatedAt: now,
				authMethod: "email_otp",
				boundFingerprint: row.boundFingerprint ?? fingerprint,
				otpAttempts: 0,
			})
			.where(eq(signatureRequest.id, row.id));

		await appendEvidence(tx, {
			requestId: row.id,
			type: "otp_verified",
			ip: ctx.ip,
			userAgent: ctx.userAgent,
			payload: { method: "email_otp" },
		});

		return { ok: true as const };
	});
}

function otpFailureMessage(reason: string): string {
	switch (reason) {
		case "too_many":
			return "Muitas tentativas com este código. Peça um código novo.";
		case "expired":
			return "O código expirou. Peça um novo.";
		case "missing":
			return "Nenhum código pendente. Peça um novo.";
		default:
			return "Código incorreto.";
	}
}

export interface SubmitSignatureInput extends SigningRequestContext {
	token: string;
	/** PNG/JPEG em data URL — desenhado no canvas ou enviado do aparelho. */
	imageDataUrl: string;
	/** Aceite explícito do termo mostrado na página. */
	consent: boolean;
}

/**
 * Grava a assinatura.
 *
 * O upload vai para o storage **dentro** da transação. É uma chamada de rede
 * segurando uma conexão, o que normalmente se evita; aqui vale porque o
 * caminho é um por signatário (nunca em lote) e o contrário — reivindicar o
 * pedido antes e gravar a imagem depois — deixaria um pedido "assinado" sem
 * imagem se o processo morresse no meio. Objeto órfão numa falha é o mal menor.
 */
export async function submitSignature(input: SubmitSignatureInput): Promise<{
	signatureId: string;
	requestId: string;
	projectId: string;
}> {
	if (!input.consent) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "É preciso aceitar o termo de assinatura eletrônica.",
		});
	}

	const parsed = parseSignatureToken(input.token);
	if (!parsed) throw invalidLink();
	const limited = await limitSignatureSubmit(parsed.requestId);
	if (!limited.success) {
		throw new TRPCError({
			code: "TOO_MANY_REQUESTS",
			message: "Muitas tentativas de envio. Aguarde alguns minutos.",
		});
	}

	const fingerprint = deviceFingerprint(input);
	let storedKey: string | null = null;

	try {
		return await db.transaction(async (tx) => {
			// Trava o pedido: dois envios simultâneos não podem produzir duas
			// assinaturas para o mesmo convite.
			const locked = await tx
				.select()
				.from(signatureRequest)
				.where(eq(signatureRequest.id, parsed.requestId))
				.for("update");
			const row = locked[0];
			if (!row || !isSignatureTokenValid(input.token, row)) {
				throw invalidLink();
			}
			if (row.status === "signed") {
				throw new TRPCError({
					code: "CONFLICT",
					message: "Este convite já foi assinado.",
				});
			}
			if (!isLiveStatus(row.status) || row.status !== "authenticated") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Confirme o código enviado por e-mail antes de assinar.",
				});
			}
			const now = new Date();
			if (
				!row.authenticatedAt ||
				now.getTime() - row.authenticatedAt.getTime() > AUTH_WINDOW_MS
			) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"A confirmação expirou. Peça um código novo para concluir a assinatura.",
				});
			}
			if (row.boundFingerprint && row.boundFingerprint !== fingerprint) {
				// Não é bloqueio permanente: registra, desarma a autenticação e
				// pede o código de novo. Quem tem o e-mail do signatário passa.
				await tx
					.update(signatureRequest)
					.set({ status: "viewed", authenticatedAt: null })
					.where(eq(signatureRequest.id, row.id));
				await appendEvidence(tx, {
					requestId: row.id,
					type: "fingerprint_changed",
					ip: input.ip,
					userAgent: input.userAgent,
					payload: { stage: "submit" },
				});
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Este link foi aberto em outro aparelho. Confirme o código novamente para assinar.",
				});
			}

			const stored = await storeCapture({
				projectId: row.projectId,
				requestId: row.id,
				dataUrl: input.imageDataUrl,
			});
			storedKey = stored.key;

			const [created] = await tx
				.insert(eventSignature)
				.values({
					projectId: row.projectId,
					name: row.signerName,
					title: row.signerTitle,
					// A chave, não a URL: o objeto é privado e quem lê (renderer,
					// painel) pede uma URL assinada de curta duração.
					imageUrl: stored.key,
					origin: "remote",
					createdByUserId: row.signerUserId,
				})
				.returning({ id: eventSignature.id });
			if (!created) {
				throw new TRPCError({
					code: "INTERNAL_SERVER_ERROR",
					message: "Não foi possível salvar a assinatura.",
				});
			}

			await tx
				.update(signatureRequest)
				.set({
					status: "signed",
					signedAt: now,
					signatureId: created.id,
					authMethod: row.authMethod ?? "email_otp",
				})
				.where(eq(signatureRequest.id, row.id));

			await appendEvidence(tx, {
				requestId: row.id,
				type: "consent_accepted",
				ip: input.ip,
				userAgent: input.userAgent,
				payload: { terms: "electronic_signature_v1" },
			});
			await appendEvidence(tx, {
				requestId: row.id,
				type: "signature_captured",
				ip: input.ip,
				userAgent: input.userAgent,
				payload: {
					width: stored.width,
					height: stored.height,
					signatureId: created.id,
				},
			});
			await appendEvidence(tx, {
				requestId: row.id,
				type: "completed",
				ip: input.ip,
				userAgent: input.userAgent,
				payload: { authMethod: row.authMethod ?? "email_otp" },
			});

			await recordEvent(tx, {
				projectId: row.projectId,
				actorUserId: row.signerUserId,
				type: "certificate.signature_collected",
				metadata: {
					signatureRequestId: row.id,
					signatureId: created.id,
					authMethod: row.authMethod ?? "email_otp",
				},
			});

			return {
				signatureId: created.id,
				requestId: row.id,
				projectId: row.projectId,
			};
		});
	} catch (error) {
		// Imagem já subiu mas a transação falhou: não deixa lixo no bucket.
		if (storedKey) {
			void storage.deleteObject(storedKey).catch(() => null);
		}
		if (error instanceof CaptureError) {
			throw new TRPCError({
				code: "BAD_REQUEST",
				message: error.message,
			});
		}
		throw error;
	}
}

/** O signatário se recusa a assinar. O motivo é opcional. */
export async function declineSignature(input: {
	token: string;
	reason?: string | null;
	context: SigningRequestContext;
}): Promise<void> {
	const parsed = parseSignatureToken(input.token);
	if (!parsed) throw invalidLink();

	await db.transaction(async (tx) => {
		const locked = await tx
			.select()
			.from(signatureRequest)
			.where(eq(signatureRequest.id, parsed.requestId))
			.for("update");
		const row = locked[0];
		if (!row || !isSignatureTokenValid(input.token, row))
			throw invalidLink();
		if (row.status === "signed") {
			throw new TRPCError({
				code: "CONFLICT",
				message: "Este convite já foi assinado.",
			});
		}
		if (!isLiveStatus(row.status)) return;

		await tx
			.update(signatureRequest)
			.set({
				status: "declined",
				declinedAt: new Date(),
				declineReason: input.reason?.trim()?.slice(0, 500) || null,
				authenticatedAt: null,
			})
			.where(eq(signatureRequest.id, row.id));

		await appendEvidence(tx, {
			requestId: row.id,
			type: "declined",
			ip: input.context.ip,
			userAgent: input.context.userAgent,
			payload: { reason: input.reason?.trim()?.slice(0, 500) || null },
		});

		await recordEvent(tx, {
			projectId: row.projectId,
			actorUserId: row.signerUserId,
			type: "certificate.signature_declined",
			metadata: {
				signatureRequestId: row.id,
				reason: input.reason?.trim()?.slice(0, 200) || null,
			},
		});
	});
}

/** Carrega o pedido e rejeita com a mesma resposta de link inválido. */
async function loadLiveRequest(requestId: string, token: string) {
	const row = await db.query.signatureRequest.findFirst({
		where: eq(signatureRequest.id, requestId),
	});
	if (!row || !isSignatureTokenValid(token, row)) throw invalidLink();
	if (!isLiveStatus(row.status)) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: linkClosedMessage(row.status),
		});
	}
	if (row.tokenExpiresAt && row.tokenExpiresAt.getTime() <= Date.now()) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "Este link expirou. Peça um novo convite à organização.",
		});
	}
	return row;
}

function linkClosedMessage(status: SignatureRequestStatus): string {
	if (status === "signed") return "Este convite já foi assinado.";
	if (status === "declined") return "Este convite foi recusado.";
	if (status === "revoked")
		return "Este convite foi cancelado pela organização.";
	return "Este link expirou. Peça um novo convite à organização.";
}

/**
 * Erro de link inválido. Mesma mensagem para token malformado, HMAC errado e
 * pedido inexistente: distinguir os casos contaria a quem sonda se um id
 * existe.
 */
function invalidLink(): TRPCError {
	return new TRPCError({
		code: "NOT_FOUND",
		message:
			"Link de assinatura inválido ou expirado. Confira o e-mail ou peça um novo convite à organização.",
	});
}
