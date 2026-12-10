import { db } from "@verific/drizzle";
import { parseCertificateSettings } from "@verific/drizzle/certificate-settings";
import { parseGamificationConfig } from "@verific/drizzle/gamification";
import { normalizeDisplayName } from "@verific/drizzle/normalize-name";
import type { SQL } from "@verific/drizzle/orm";
import {
	and,
	asc,
	count,
	desc,
	eq,
	exists,
	inArray,
	isNull,
	or,
	sql,
} from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	activityWaitlist,
	participant,
	participantOnActivity,
	project,
	sessionAttendance,
	user,
} from "@verific/drizzle/schema";
import { z } from "@verific/zod";

import { parseCheckInCode } from "../lib/checkin-code";
import { recordEvent } from "../lib/event-log";
import {
	awardSessionAttendance,
	awardSessionCompletion,
	type StickerAward,
} from "../lib/gamification";
import {
	accessHasPermission,
	getProjectAccess,
	isActivityMonitor,
	requireProjectPermission,
} from "../lib/project-access";
import { fuzzyRank, fuzzySearch, searchWithTypoFallback } from "../lib/search";
import {
	loadNotificationRecipients,
	notifyEventRegistrationRemoved,
} from "../notifications";
import { getParticipantsParams } from "../schemas";
import { countEnrolled, lockActivity } from "../seats";
import { settleActivity } from "../waitlist";

// Re-export client-safe schema so existing server imports keep working.
// Client components must import from `@verific/api/schemas` instead.
export { getParticipantsParams };

import { TRPCError } from "@trpc/server";

import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";

export const participantsRouter = createTRPCRouter({
	getParticipant: protectedProcedure
		.input(
			z.object({
				participantId: z.string().uuid(),
			}),
		)
		.query(async ({ input, ctx }) => {
			const { participantId } = input;

			const requestUserId = ctx.session?.user.id;
			if (!requestUserId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message:
						"User must be logged in to access participant data",
				});
			}

			const participantData = await db.query.participant.findFirst({
				where: eq(participant.id, participantId),
				with: {
					user: {
						columns: {
							name: true,
							email: true,
							image_url: true,
						},
					},
					participantOnActivity: {
						with: {
							activity: {
								columns: {
									workload: true,
								},
							},
						},
					},
					project: {
						with: {
							moderators: {
								columns: {
									userId: true,
								},
							},
						},
					},
				},
			});

			if (!participantData) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participant not found",
				});
			}

			const isModerator =
				participantData.project.moderators.some(
					(mod) => mod.userId === requestUserId,
				) || participantData.project.ownerId === requestUserId;

			const profilesEnabled = Boolean(
				participantData.project.profilesEnabled,
			);

			if (
				!isModerator &&
				participantData.userId !== requestUserId &&
				!profilesEnabled
			) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message:
						"You do not have permission to view this participant's data",
				});
			}

			// Verificamos se o participante requerido é um moderador
			const isModeratorParticipant =
				participantData.project.moderators.some(
					(mod) => mod.userId === participantData.userId,
				) || participantData.project.ownerId === participantData.userId;

			// Calcula o total de atividades e horas
			const activitiesAttended =
				participantData.participantOnActivity.length;
			const hours = participantData.participantOnActivity.reduce(
				(acc, pa) => {
					return acc + (pa.activity.workload || 0);
				},
				0,
			);

			// Com perfis públicos, qualquer logado chega aqui; o e-mail só
			// vai para a organização e para o próprio participante
			const canSeeEmail =
				isModerator || participantData.userId === requestUserId;
			// As inscrições e a equipe só servem aos cálculos acima
			const {
				participantOnActivity: _enrollments,
				project: { moderators: _moderators, ...eventData },
				...participantRow
			} = participantData;

			return {
				participant: {
					...participantRow,
					project: eventData,
					user: {
						...participantData.user,
						email: canSeeEmail ? participantData.user.email : null,
					},
				},
				hours,
				totalEventsAttended: activitiesAttended,
				isModeratorParticipant,
				isModerator,
				profilesEnabled,
			};
		}),

	getParticipants: protectedProcedure
		.input(
			getParticipantsParams.extend({
				projectId: z.string().uuid(), // ID do projeto
			}),
		)
		.query(async ({ input, ctx }) => {
			const {
				projectId,
				role,
				sort,
				query: search,
				page: pageIndex,
				pageSize,
			} = input;

			await requireProjectPermission(
				projectId,
				ctx.session.user.id,
				"participants.view",
			);

			const searchColumns = [user.name, user.email];
			const searchRank = fuzzyRank(searchColumns, search);

			let roleFilter: SQL | undefined;
			if (role && role.length > 0) {
				roleFilter = exists(
					db
						.select()
						.from(participantOnActivity)
						.innerJoin(
							activity,
							eq(participantOnActivity.activityId, activity.id),
						)
						.where(
							and(
								eq(
									participantOnActivity.participantId,
									participant.id,
								),
								eq(activity.projectId, projectId),
								inArray(participantOnActivity.role, role),
							),
						),
				);
			}

			let orderByClause;

			switch (sort) {
				case "asc":
					orderByClause = asc(participant.joinedAt);
					break;
				case "desc":
					orderByClause = desc(participant.joinedAt);
					break;
				case "name_asc":
					orderByClause = asc(user.name);
					break;
				case "name_desc":
					orderByClause = desc(user.name);
					break;
				default:
					// "recent"
					orderByClause = desc(participant.joinedAt);
			}

			const loadPage = async (approximate: boolean) => {
				const where = and(
					eq(participant.projectId, projectId),
					fuzzySearch(searchColumns, search, { approximate }),
					roleFilter,
				);
				const [participants, countResult] = await Promise.all([
					db
						.select({
							id: participant.id,
							userId: participant.userId,
							projectId: participant.projectId,
							joinedAt: participant.joinedAt,
							shortId: participant.shortId,
							user: {
								name: user.name,
								email: user.email,
								image_url: user.image_url,
							},
						})
						.from(participant)
						.leftJoin(user, eq(participant.userId, user.id))
						.where(where)
						// Relevância primeiro; o id desempata nomes iguais e
						// mantém a paginação estável.
						.orderBy(
							...(searchRank
								? [
										desc(searchRank),
										orderByClause,
										asc(participant.id),
									]
								: [orderByClause, asc(participant.id)]),
						)
						.limit(pageSize)
						.offset(pageIndex ? (pageIndex - 1) * pageSize : 0),
					db
						.select({ amount: count() })
						.from(participant)
						.leftJoin(user, eq(participant.userId, user.id))
						.where(where),
				]);
				return { participants, amount: countResult?.[0]?.amount ?? 0 };
			};

			const [{ participants, amount }, emailDomains] = await Promise.all([
				searchWithTypoFallback(search, loadPage),
				// Extrai os domínios de e-mail únicos dos participantes
				db
					.select({
						emailDomain: sql`SPLIT_PART(${user.email}, '@', 2)`,
					})
					.from(participant)
					.leftJoin(user, eq(participant.userId, user.id))
					.where(eq(participant.projectId, projectId))
					.groupBy(sql`SPLIT_PART(${user.email}, '@', 2)`),
			]);

			const pageCount = Math.ceil(amount / pageSize);

			return {
				participants,
				pageCount,
				amount,
				emailDomains: emailDomains.map(
					(ed) => ed.emailDomain,
				) as string[],
			};
		}),

	/**
	 * Busca para o credenciamento manual. Liberada para quem credencia na
	 * recepção e para monitores da atividade, que não veem contatos: a
	 * resposta não traz e-mail, e só quem pode ver participantes busca por ele.
	 */
	searchCheckInCandidates: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				activityId: z.string().uuid().optional(),
				query: z.string().trim().max(200).optional(),
				page: z.number().int().min(0).default(0),
				pageSize: z.number().int().min(1).max(50).default(20),
			}),
		)
		.query(async ({ input, ctx }) => {
			const { projectId, activityId, query, page, pageSize } = input;
			const userId = ctx.session.user.id;

			const access = await getProjectAccess(projectId, userId);
			const canCheckIn =
				(access && accessHasPermission(access, "reception.manage")) ||
				(activityId !== undefined &&
					(await isActivityMonitor(projectId, activityId, userId)));
			if (!canCheckIn) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message: "Você não tem permissão para credenciar.",
				});
			}
			const canSeeContacts =
				access !== null &&
				accessHasPermission(access, "participants.view");

			const searchColumns = canSeeContacts
				? [user.name, user.email]
				: [user.name];
			const searchRank = fuzzyRank(searchColumns, query);

			const loadPage = async (approximate: boolean) => {
				const where = and(
					eq(participant.projectId, projectId),
					query
						? or(
								fuzzySearch(searchColumns, query, {
									approximate,
								}),
								eq(participant.shortId, query),
							)
						: undefined,
				);
				const [participants, countResult] = await Promise.all([
					db
						.select({
							id: participant.id,
							shortId: participant.shortId,
							user: {
								name: user.name,
								image_url: user.image_url,
							},
						})
						.from(participant)
						.leftJoin(user, eq(participant.userId, user.id))
						.where(where)
						.orderBy(
							...(searchRank
								? [
										desc(searchRank),
										asc(user.name),
										asc(participant.id),
									]
								: [asc(user.name), asc(participant.id)]),
						)
						.limit(pageSize)
						.offset(page * pageSize),
					db
						.select({ amount: count() })
						.from(participant)
						.leftJoin(user, eq(participant.userId, user.id))
						.where(where),
				]);
				return { participants, amount: countResult[0]?.amount ?? 0 };
			};

			const { participants, amount } = await searchWithTypoFallback(
				query,
				loadPage,
			);
			return {
				participants,
				amount,
				pageCount: Math.ceil(amount / pageSize),
			};
		}),

	checkParticipant: protectedProcedure
		.input(
			z.object({
				projectUrl: z.string(),
			}),
		)
		.query(async ({ input, ctx }) => {
			const { projectUrl } = input;
			const userId = ctx.session.user.id;

			// Faz uma única query para verificar se existe o participante no projeto pelo projectUrl
			const result = await db
				.select({ exists: count() })
				.from(participant)
				.innerJoin(project, eq(participant.projectId, project.id))
				.where(
					and(
						eq(project.url, projectUrl),
						eq(participant.userId, userId),
					),
				);

			return (result?.[0]?.exists ?? 0) > 0;
		}),

	getParticipantIdByProjectUrl: publicProcedure
		.input(
			z.object({
				projectUrl: z.string(),
			}),
		)
		.query(async ({ input, ctx }) => {
			const { projectUrl } = input;
			const userId = ctx.session?.user?.id;

			if (!userId) {
				return { participantId: null };
			}

			const result = await db
				.select({ id: participant.id })
				.from(participant)
				.innerJoin(project, eq(participant.projectId, project.id))
				.where(
					and(
						eq(project.url, projectUrl),
						eq(participant.userId, userId),
					),
				);

			return { participantId: result?.[0]?.id ?? null, userId };
		}),

	updateSessionPresence: protectedProcedure
		.input(
			z.object({
				sessionId: z.string().uuid(),
				// shortId do ingresso ou URL pública do perfil do crachá.
				code: z.string().trim().min(1).max(2048),
				/** `out` registra a saída (quando o organizador habilitou). */
				mode: z.enum(["in", "out"]).default("in"),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const { sessionId, code, mode } = input;

			let parsed: ReturnType<typeof parseCheckInCode>;
			try {
				parsed = parseCheckInCode(code);
			} catch {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "QR inválido para credenciamento.",
				});
			}

			const session = await db.query.activitySession.findFirst({
				where: eq(activitySession.id, sessionId),
				with: {
					activity: {
						columns: { id: true, projectId: true },
						with: {
							project: {
								columns: {
									id: true,
									ownerId: true,
									startDate: true,
									endDate: true,
									gamification: true,
									profilesEnabled: true,
								},
								with: {
									moderators: { columns: { userId: true } },
								},
							},
						},
					},
				},
			});

			if (!session?.activity) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Sessão não encontrada",
				});
			}

			// Credenciamento pode ser feito por:
			// 1. Equipe do evento (dono ou moderador do projeto)
			// 2. Monitores da atividade (participantes com role "monitor" na atividade)
			const staffUserId = ctx.session.user.id;
			const event = session.activity.project;
			const activityId = session.activity.id;

			const access = await getProjectAccess(event.id, staffUserId);
			const isEventStaff = access
				? accessHasPermission(access, "reception.manage")
				: false;

			const isMonitor = await isActivityMonitor(
				event.id,
				activityId,
				staffUserId,
			);

			if (!isEventStaff && !isMonitor) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message:
						"Apenas a equipe do evento ou monitores da atividade podem credenciar.",
				});
			}

			const config = parseGamificationConfig(event.gamification);
			if (mode === "out" && !config.sessions.checkoutEnabled) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Checkout não está habilitado neste evento.",
				});
			}

			// Resolve o código para o participante, sempre no escopo do
			// evento da sessão (índice único projectId + shortId).
			const row = await db.query.participant.findFirst({
				where: and(
					eq(participant.projectId, event.id),
					eq(participant.shortId, parsed.shortId),
				),
				columns: { id: true },
				with: { user: { columns: { name: true } } },
			});
			if (!row) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participante não encontrado neste evento.",
				});
			}
			if (!row.user.name) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participante não encontrado.",
				});
			}
			const participantId = row.id;
			const participantName = row.user.name;

			// Papel do participante nesta atividade, resolvido uma única vez:
			// nulo = não inscrito, "participant" = inscrito, "monitor" = monitor.
			let enrollmentRole: "participant" | "monitor" | null = null;
			if (mode === "in") {
				const [enrollment] = await db
					.select({ role: participantOnActivity.role })
					.from(participantOnActivity)
					.where(
						and(
							eq(participantOnActivity.activityId, activityId),
							eq(
								participantOnActivity.participantId,
								participantId,
							),
						),
					);
				enrollmentRole = enrollment?.role ?? null;
			}

			// Monitores não são participantes. Credenciá-los (inclusive a si
			// mesmos) criaria presença sem inscrição de participante, inflando
			// a contagem de presentes. Bloqueamos o check-in de monitores.
			if (enrollmentRole === "monitor") {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message:
						"Monitores não podem ser credenciados como participantes.",
				});
			}

			// Só permite credenciar quem está inscrito na atividade,
			// exceto se o credenciador for monitor da atividade
			if (mode === "in" && !isMonitor && enrollmentRole === null) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Participante não está inscrito na atividade",
				});
			}

			// Monitor credencia quem não está inscrito: marcamos para criar o vínculo
			// (enrollment) dentro da transação, permitindo overbooking quando cheio.
			const autoEnroll =
				mode === "in" && isMonitor && enrollmentRole === null;

			const sessionRef = {
				id: session.id,
				startsAt: session.startsAt,
				endsAt: session.endsAt,
			};

			const result = await db.transaction(async (tx) => {
				let alreadyPresent = false;
				let alreadyCheckedOut = false;
				let completed = false;
				let pointsAwarded = 0;
				let totalPoints = 0;
				let unlockedStickers: StickerAward[] = [];

				// Monitor credencia não-inscrito: cria o vínculo (enrollment),
				// permitindo overbooking quando a atividade está cheia.
				if (autoEnroll) {
					const locked = await lockActivity(tx, activityId);
					const enrolledCount = await countEnrolled(tx, activityId);
					const full =
						locked.participantsLimit != null &&
						enrolledCount >= locked.participantsLimit;
					await tx
						.insert(participantOnActivity)
						.values({
							activityId,
							participantId,
							role: "participant",
							noShow: false,
							overbooked: full,
							overbookReason: full
								? "Credenciamento pelo monitor."
								: null,
							overbookedByUserId: full ? staffUserId : null,
							overbookedAt: full ? new Date() : null,
						})
						.onConflictDoNothing();
				}

				if (mode === "in") {
					const inserted = await tx
						.insert(sessionAttendance)
						.values({
							sessionId,
							participantId,
							joinedAt: new Date(),
						})
						.onConflictDoNothing()
						.returning({
							sessionId: sessionAttendance.sessionId,
						});
					alreadyPresent = inserted.length === 0;

					const attendance =
						await tx.query.sessionAttendance.findFirst({
							where: and(
								eq(sessionAttendance.sessionId, sessionId),
								eq(
									sessionAttendance.participantId,
									participantId,
								),
							),
							columns: { joinedAt: true, leftAt: true },
						});
					if (!attendance) {
						throw new TRPCError({
							code: "INTERNAL_SERVER_ERROR",
							message: "Falha ao registrar presença.",
						});
					}

					try {
						await tx.transaction(async (sp) => {
							const attendancePoints =
								await awardSessionAttendance(sp, {
									project: event,
									participantId,
									session: sessionRef,
								});
							pointsAwarded = attendancePoints.pointsAwarded;
							totalPoints = attendancePoints.totalPoints;
							unlockedStickers =
								attendancePoints.unlockedStickers;
						});
					} catch {
						// Gamificação nunca bloqueia o credenciamento.
						pointsAwarded = 0;
						totalPoints = 0;
						unlockedStickers = [];
					}
				} else {
					const attendance =
						await tx.query.sessionAttendance.findFirst({
							where: and(
								eq(sessionAttendance.sessionId, sessionId),
								eq(
									sessionAttendance.participantId,
									participantId,
								),
							),
							columns: { joinedAt: true, leftAt: true },
						});
					if (!attendance) {
						throw new TRPCError({
							code: "BAD_REQUEST",
							message:
								"Participante não fez check-in nesta sessão.",
						});
					}

					const now = new Date();
					const updated = attendance.leftAt
						? []
						: await tx
								.update(sessionAttendance)
								.set({
									leftAt: now,
									leftAtByUserId: staffUserId,
								})
								.where(
									and(
										eq(
											sessionAttendance.sessionId,
											sessionId,
										),
										eq(
											sessionAttendance.participantId,
											participantId,
										),
										isNull(sessionAttendance.leftAt),
									),
								)
								.returning({
									leftAt: sessionAttendance.leftAt,
								});
					alreadyCheckedOut = updated.length === 0;
					const leftAt =
						updated[0]?.leftAt ?? attendance.leftAt ?? now;

					try {
						await tx.transaction(async (sp) => {
							// Garante os pontos-base mesmo se o check-in
							// ocorreu antes da gamificação ser ligada.
							const attendancePoints =
								await awardSessionAttendance(sp, {
									project: event,
									participantId,
									session: sessionRef,
								});
							const completion = await awardSessionCompletion(
								sp,
								{
									project: event,
									participantId,
									session: sessionRef,
									joinedAt: attendance.joinedAt,
									leftAt,
								},
							);
							completed = completion.completed;
							pointsAwarded =
								attendancePoints.pointsAwarded +
								completion.pointsAwarded;
							totalPoints = Math.max(
								attendancePoints.totalPoints,
								completion.totalPoints,
							);
							unlockedStickers = [
								...attendancePoints.unlockedStickers,
								...completion.unlockedStickers,
							];
						});
					} catch {
						pointsAwarded = 0;
						totalPoints = 0;
						unlockedStickers = [];
					}
				}

				if (mode === "in" && !alreadyPresent) {
					await recordEvent(tx, {
						projectId: event.id,
						activityId,
						participantId,
						actorUserId: staffUserId,
						type: "session.checkin",
						metadata: { sessionId },
					});
				} else if (mode === "out" && !alreadyCheckedOut) {
					await recordEvent(tx, {
						projectId: event.id,
						activityId,
						participantId,
						actorUserId: staffUserId,
						type: "session.checkout",
						metadata: { sessionId },
					});
				}

				return {
					success: true as const,
					participantId,
					name: participantName,
					mode,
					alreadyPresent,
					alreadyCheckedOut,
					completed,
					pointsAwarded,
					totalPoints,
					unlockedStickers,
				};
			});

			return result;
		}),
	removeParticipant: protectedProcedure
		.input(
			z.object({
				participantId: z.string().uuid(),
				/** Optional reason shown in the removal e-mail. */
				reason: z.string().trim().max(500).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const { participantId, reason } = input;
			const requestUserId = ctx.session?.user.id;

			if (!requestUserId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "User must be logged in",
				});
			}

			const participantData = await db.query.participant.findFirst({
				where: eq(participant.id, participantId),
				with: {
					user: { columns: { name: true } },
					project: {
						with: {
							moderators: {
								columns: {
									userId: true,
								},
							},
						},
					},
				},
			});

			if (!participantData) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participant not found",
				});
			}

			await requireProjectPermission(
				participantData.project.id,
				requestUserId,
				"participants.manage",
			);

			// Capturado antes do delete: a linha de participante some na
			// transação e o e-mail de aviso precisa de um destinatário.
			const contacts = await loadNotificationRecipients([participantId]);
			const recipientEmail = contacts.get(participantId);

			// Atividades em que a pessoa ocupa vaga ou está na fila: a remoção
			// (em cascata) libera lugar para o próximo de cada fila
			const [enrolled, queued] = await Promise.all([
				db
					.select({ activityId: participantOnActivity.activityId })
					.from(participantOnActivity)
					.where(
						eq(participantOnActivity.participantId, participantId),
					),
				db
					.select({ activityId: activityWaitlist.activityId })
					.from(activityWaitlist)
					.where(
						and(
							eq(activityWaitlist.participantId, participantId),
							inArray(activityWaitlist.status, [
								"waiting",
								"offered",
							]),
						),
					),
			]);
			const activityIds = [
				...new Set(
					[...enrolled, ...queued].map((row) => row.activityId),
				),
			].sort();

			await db.transaction(async (tx) => {
				const locked = [];
				for (const activityId of activityIds) {
					locked.push(await lockActivity(tx, activityId));
				}

				// Grava antes do delete: o snapshot do nome preserva o registro
				// e a FK é anulada em cascata.
				await recordEvent(tx, {
					projectId: participantData.project.id,
					participantId,
					actorUserId: requestUserId,
					type: "participant.removed_event",
					participantName: participantData.user.name,
					metadata: { reason: reason ?? null, activityIds },
				});

				await tx
					.delete(participant)
					.where(eq(participant.id, participantId));

				for (const lockedActivity of locked) {
					await settleActivity(tx, lockedActivity);
				}
			});

			if (recipientEmail) {
				void notifyEventRegistrationRemoved({
					eventId: participantData.project.id,
					registrationId: participantId,
					participantName: participantData.user.name,
					to: recipientEmail,
					...(reason ? { reason } : {}),
				});
			}

			return { success: true };
		}),
	removeSelfFromEvent: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const { projectId } = input;
			const requestUserId = ctx.session?.user.id;

			if (!requestUserId) {
				throw new TRPCError({
					code: "UNAUTHORIZED",
					message: "User must be logged in",
				});
			}

			// Find the participant for the current user in this project
			const participantData = await db.query.participant.findFirst({
				where: and(
					eq(participant.projectId, projectId),
					eq(participant.userId, requestUserId),
				),
				with: {
					project: {
						with: {
							moderators: {
								columns: {
									userId: true,
								},
							},
						},
					},
				},
			});

			if (!participantData) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participant not found",
				});
			}

			const participantId = participantData.id;

			// Atividades em que a pessoa ocupa vaga ou está na fila: a remoção
			// (em cascata) libera lugar para o próximo de cada fila
			const [enrolled, queued] = await Promise.all([
				db
					.select({ activityId: participantOnActivity.activityId })
					.from(participantOnActivity)
					.where(
						eq(participantOnActivity.participantId, participantId),
					),
				db
					.select({ activityId: activityWaitlist.activityId })
					.from(activityWaitlist)
					.where(
						and(
							eq(activityWaitlist.participantId, participantId),
							inArray(activityWaitlist.status, [
								"waiting",
								"offered",
							]),
						),
					),
			]);
			const activityIds = [
				...new Set(
					[...enrolled, ...queued].map((row) => row.activityId),
				),
			].sort();

			await db.transaction(async (tx) => {
				const locked = [];
				for (const activityId of activityIds) {
					locked.push(await lockActivity(tx, activityId));
				}

				await recordEvent(tx, {
					projectId,
					participantId,
					actorUserId: requestUserId,
					type: "participant.removed_event",
					metadata: { self: true, activityIds },
				});

				await tx
					.delete(participant)
					.where(eq(participant.id, participantId));

				for (const lockedActivity of locked) {
					await settleActivity(tx, lockedActivity);
				}
			});

			return { success: true };
		}),

	updateParticipantDisplayName: protectedProcedure
		.input(
			z.object({
				participantId: z.string().uuid(),
				displayName: z.string().trim().min(1).max(240),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const row = await db.query.participant.findFirst({
				where: eq(participant.id, input.participantId),
				columns: { id: true, projectId: true },
			});
			if (!row) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Participante não encontrado.",
				});
			}
			await requireProjectPermission(
				row.projectId,
				ctx.session.user.id,
				"participants.manage",
			);
			const normalized = normalizeDisplayName(input.displayName);
			await db
				.update(participant)
				.set({ displayName: normalized })
				.where(eq(participant.id, input.participantId));
			return { displayName: normalized };
		}),

	updateMyDisplayName: protectedProcedure
		.input(
			z.object({
				projectId: z.string().uuid(),
				displayName: z.string().trim().min(1).max(240),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const projectRow = await db.query.project.findFirst({
				where: eq(project.id, input.projectId),
				columns: {
					id: true,
					isArchived: true,
					certificateSettings: true,
				},
			});
			if (!projectRow) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Evento não encontrado.",
				});
			}
			if (projectRow.isArchived) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Evento arquivado: o nome só pode ser corrigido pela organização.",
				});
			}
			const settings = parseCertificateSettings(
				projectRow.certificateSettings,
			);
			if (!settings.nameEdit.allowParticipantEdit) {
				throw new TRPCError({
					code: "FORBIDDEN",
					message:
						"Edição de nome pelo participante está desativada neste evento.",
				});
			}
			const normalized = normalizeDisplayName(input.displayName);
			const updated = await db
				.update(participant)
				.set({ displayName: normalized })
				.where(
					and(
						eq(participant.projectId, input.projectId),
						eq(participant.userId, ctx.session.user.id),
					),
				)
				.returning({ id: participant.id });
			if (updated.length === 0) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Inscrição não encontrada.",
				});
			}
			return { displayName: normalized };
		}),

	getMyDisplayNameSettings: protectedProcedure
		.input(z.object({ projectId: z.string().uuid() }))
		.query(async ({ input, ctx }) => {
			const [projectRow, participantRow] = await Promise.all([
				db.query.project.findFirst({
					where: eq(project.id, input.projectId),
					columns: {
						id: true,
						isArchived: true,
						certificateSettings: true,
					},
				}),
				db.query.participant.findFirst({
					where: and(
						eq(participant.projectId, input.projectId),
						eq(participant.userId, ctx.session.user.id),
					),
					columns: { id: true, displayName: true },
				}),
			]);
			if (!projectRow || !participantRow) return null;
			const settings = parseCertificateSettings(
				projectRow.certificateSettings,
			);
			return {
				allowParticipantEdit: settings.nameEdit.allowParticipantEdit,
				isArchived: Boolean(projectRow.isArchived),
				displayName: participantRow.displayName,
			};
		}),
});
