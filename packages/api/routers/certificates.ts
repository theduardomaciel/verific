import { TRPCError } from "@trpc/server";
import { randomUUID } from "node:crypto";

import { db } from "@verific/drizzle";
import {
	certificateRequestMessageSchema,
	certificateRequestReasonSchema,
	certificateRequestStatusSchema,
} from "@verific/drizzle/certificate-requests";
import {
	certificateSettingsSchema,
	parseCertificateSettings,
} from "@verific/drizzle/certificate-settings";
import {
	certificateKindSchema,
	certificateScopeSchema,
	certificateIssueScopeSchema,
	certificateTemplateLayoutSchema,
	parseCertificateTemplateLayout,
	templateScopeForIssueScope,
} from "@verific/drizzle/certificate-template";
import {
	and,
	count,
	desc,
	eq,
	ilike,
	inArray,
	isNull,
	sql,
} from "@verific/drizzle/orm";
import {
	activity,
	documentTemplate,
	documentTemplateVersion,
	eventCertificate,
	formField,
	formVersion,
	participant,
	project,
	user,
} from "@verific/drizzle/schema";
import { appUrl } from "@verific/env";
import { z } from "@verific/zod";

import { assertCertificateArchiveGate } from "../certificates/archive";
import { optimizeCertificateArtwork } from "../certificates/artwork";
import {
	buildCertificateCandidates,
	type CertificateCandidate,
} from "../certificates/candidates";
import { certificateCandidateSortOptions } from "../certificates/candidates-sort";
import {
	normalizeCertificateCode,
	groupCertificateCode,
} from "../certificates/codes";
import { certificateCandidateEligibilityFilterOptions } from "../certificates/eligibility";
import {
	exportCertificatesCsv,
	getCertificateExport,
	startCertificateExport,
} from "../certificates/exports";
import { loadSnapshotFormFields } from "../certificates/form-values";
import { buildHolderCertificateOffer } from "../certificates/holder-offer";
import { buildCertificateInvitationPlan } from "../certificates/invitations";
import {
	issueCertificates as issueCertificatesImpl,
	reissueCertificate as reissueCertificateImpl,
	revokeCertificate as revokeCertificateImpl,
} from "../certificates/issue";
import {
	certificateNotificationTargets,
	certificateTargetId,
	loadCertificateNotificationState,
} from "../certificates/notification-state";
import { renderCertificatePdf } from "../certificates/pdf";
import { maskCertificateName } from "../certificates/public";
import { checkSelfIssueRateLimit } from "../certificates/rate-limit";
import {
	createCertificateReviewRequest,
	listCertificateReviewRequests,
	resolveCertificateReviewRequest,
} from "../certificates/requests";
import {
	assertSealedSettingsUnchanged,
	getCertificateSeal,
	reopenCertificationSeal as reopenCertificationSealImpl,
} from "../certificates/seal";
import { issueMyCertificate as issueMyCertificateImpl } from "../certificates/self-issue";
import { resolveSignatureArt } from "../certificates/signature-art";
import { buildWorkloadSummary } from "../certificates/summary";
import {
	buildStarterCertificateLayout,
	layoutHasVerification,
} from "../certificates/template";
import { recordEvent } from "../lib/event-log";
import { containsPattern } from "../lib/like";
import {
	requireProjectOwner,
	requireProjectPermission,
} from "../lib/project-access";
import {
	loadNotificationRecipients,
	notifyCertificatesAvailable,
	notifyCertificateRequestReceived,
	notifyCertificatesReadyToIssue,
	notifyMinimumWorkloadNotMet,
} from "../notifications/triggers";
import { loadSigningIdentity } from "../signatures/signing-identity";
import { createTRPCRouter, protectedProcedure, publicProcedure } from "../trpc";

function matchesCertificateSearch(
	candidate: Pick<
		CertificateCandidate,
		"holderName" | "activityTitle" | "roleLabel"
	>,
	query: string,
) {
	return (
		candidate.holderName.toLowerCase().includes(query) ||
		(candidate.activityTitle ?? "").toLowerCase().includes(query) ||
		candidate.roleLabel.toLowerCase().includes(query)
	);
}

/**
 * Filtro da aba Emitidos, usado pela listagem e pelos avisos.
 *
 * Revogados (inclui os substituídos na reemissão e no certificado geral) não
 * são mais válidos: não aparecem como emitidos nem recebem aviso.
 */
function issuedCertificatesFilter(input: {
	projectId: string;
	kind?: z.infer<typeof certificateKindSchema>;
	scope?: z.infer<typeof certificateIssueScopeSchema>;
	activityId?: string;
	query?: string;
}) {
	return and(
		eq(eventCertificate.projectId, input.projectId),
		isNull(eventCertificate.revokedAt),
		input.kind ? eq(eventCertificate.kind, input.kind) : undefined,
		input.scope ? eq(eventCertificate.scope, input.scope) : undefined,
		input.activityId
			? eq(eventCertificate.activityId, input.activityId)
			: undefined,
		input.query
			? ilike(
					sql`${eventCertificate.snapshot}->>'holderName'`,
					containsPattern(input.query),
				)
			: undefined,
	);
}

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
				seal: await getCertificateSeal(input.projectId),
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
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);

			// Selo: as regras que definem o que um certificado certifica param
			// de mudar depois da primeira emissão. O parse completa a marca de
			// "todas as atividades", que a tela não precisa mandar.
			const settings = parseCertificateSettings(input.settings);
			assertSealedSettingsUnchanged({
				before: parseCertificateSettings(row.certificateSettings),
				after: settings,
				seal: await getCertificateSeal(input.projectId),
			});

			await db.transaction(async (tx) => {
				await tx
					.update(project)
					.set({ certificateSettings: settings })
					.where(eq(project.id, input.projectId));
				await recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.settings_changed",
					metadata: {
						issuanceMode: input.settings.issuance.mode,
						receptionMode: input.settings.reception.mode,
						receptionRequiresActivity:
							input.settings.reception.requiresActivity,
						minimumWorkloadEnabled:
							input.settings.minimumWorkload.enabled,
						speakerMode: input.settings.speakerMode,
						monitorMode: input.settings.monitorMode,
						overlapPolicy: input.settings.overlapPolicy,
					},
				});
			});

			return { settings: input.settings };
		}),

	getCertificateFieldOptions: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const version = await db.query.formVersion.findFirst({
				where: and(
					eq(formVersion.projectId, input.projectId),
					isNull(formVersion.activityId),
					eq(formVersion.isPublished, true),
				),
				orderBy: desc(formVersion.version),
				columns: { id: true, version: true },
			});
			if (!version) return { version: null, fields: [] };
			const fields = await db.query.formField.findMany({
				where: and(
					eq(formField.formVersionId, version.id),
					eq(formField.isActive, true),
				),
				columns: { key: true, label: true, type: true },
				orderBy: (row, { asc }) => [asc(row.order)],
			});
			return {
				version: { id: version.id, version: version.version },
				fields,
			};
		}),

	getCertificateTemplate: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateScopeSchema,
			}),
		)
		.query(async ({ input, ctx }) => {
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const settings = parseCertificateSettings(row.certificateSettings);
			const template = await db.query.documentTemplate.findFirst({
				where: and(
					eq(documentTemplate.projectId, input.projectId),
					eq(documentTemplate.kind, `certificate_${input.kind}`),
					eq(documentTemplate.scope, input.scope),
				),
			});
			return {
				template: template
					? {
							id: template.id,
							version: template.version,
							ready: template.ready,
							name: template.name,
							updatedAt: template.updatedAt.toISOString(),
						}
					: null,
				layout:
					template?.layout ??
					buildStarterCertificateLayout({
						kind: input.kind,
						scope: input.scope,
						settings,
						eventName: row.name,
					}),
			};
		}),

	saveCertificateTemplate: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateScopeSchema,
				layout: certificateTemplateLayoutSchema,
				name: z.string().trim().min(1).max(120).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const kind = `certificate_${input.kind}`;
			const existingTemplate = await db.query.documentTemplate.findFirst({
				where: and(
					eq(documentTemplate.projectId, input.projectId),
					eq(documentTemplate.kind, kind),
					eq(documentTemplate.scope, input.scope),
				),
			});

			let layout = input.layout;
			const previousArtwork = parseCertificateTemplateLayout(
				existingTemplate?.layout,
			).artworkUrl;
			if (layout.artworkUrl && layout.artworkUrl !== previousArtwork) {
				const optimized = await optimizeCertificateArtwork({
					url: layout.artworkUrl,
					projectId: input.projectId,
				});
				layout = {
					...layout,
					artworkUrl: optimized.url,
					artworkPixels: optimized.pixels ?? layout.artworkPixels,
				};
			}
			const ready = layoutHasVerification(layout.elements);

			const result = await db.transaction(async (tx) => {
				const existing = existingTemplate;
				if (existing) {
					const version = existing.version + 1;
					await tx
						.update(documentTemplate)
						.set({
							layout,
							version,
							ready,
							name: input.name ?? existing.name,
						})
						.where(eq(documentTemplate.id, existing.id));
					await tx.insert(documentTemplateVersion).values({
						templateId: existing.id,
						version,
						layout,
						createdByUserId: ctx.session.user.id,
					});
					return { id: existing.id, version };
				}

				const [created] = await tx
					.insert(documentTemplate)
					.values({
						projectId: input.projectId,
						kind,
						scope: input.scope,
						name:
							input.name ??
							(input.kind === "participant"
								? "Certificado de participação"
								: input.kind === "monitor"
									? "Certificado de monitoria"
									: "Certificado de palestrante"),
						layout,
						version: 1,
						ready,
						createdByUserId: ctx.session.user.id,
					})
					.returning({
						id: documentTemplate.id,
						version: documentTemplate.version,
					});
				if (!created)
					throw new Error("Não foi possível salvar o modelo.");
				await tx.insert(documentTemplateVersion).values({
					templateId: created.id,
					version: created.version,
					layout,
					createdByUserId: ctx.session.user.id,
				});
				return created;
			});

			await db.transaction(async (tx) => {
				await recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.template_published",
					metadata: {
						kind: input.kind,
						scope: input.scope,
						templateId: result.id,
						version: result.version,
					},
				});
			});

			return result;
		}),

	renderCertificateSample: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateScopeSchema,
				layout: certificateTemplateLayoutSchema,
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const projectRow = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const settings = parseCertificateSettings(
				projectRow.certificateSettings,
			);
			const [participantRow, activityRow] = await Promise.all([
				db.query.participant.findFirst({
					where: eq(participant.projectId, input.projectId),
					columns: { id: true, displayName: true },
					with: { user: { columns: { name: true } } },
				}),
				db.query.activity.findFirst({
					where: eq(activity.projectId, input.projectId),
					columns: {
						id: true,
						name: true,
						category: true,
						workload: true,
					},
					with: {
						sessions: {
							columns: { startsAt: true, endsAt: true },
							orderBy: (row, { asc }) => [asc(row.startsAt)],
						},
					},
				}),
			]);
			const firstSession = activityRow?.sessions[0];
			const lastSession =
				activityRow?.sessions[activityRow.sessions.length - 1];
			const category = (activityRow?.category ??
				"other") as keyof typeof settings.roleMap;
			const sampleCode = "ABCDEFGHJKLM";
			// A amostra desenha a mesma arte que o certificado emitido: sem
			// isso o bloco de assinatura saía vazio no PDF de exemplo, e só
			// emitir um certificado de verdade mostrava o resultado. A página
			// de registro fica de fora de propósito — a amostra não assinou
			// nada.
			const { art } = await resolveSignatureArt(input.layout);
			const bytes = await renderCertificatePdf({
				layout: input.layout,
				code: sampleCode,
				verificationUrl: `${appUrl}/validar/${sampleCode}`,
				issuedAt: new Date(),
				snapshot: {
					holderName:
						participantRow?.displayName?.trim() ||
						participantRow?.user.name ||
						"Nome do Participante",
					workloadMinutes: Math.round(
						(activityRow?.workload ?? 1) * 60,
					),
					roleLabel:
						settings.roleMap[category]?.role ?? "participante",
					formFields: {},
					activities: activityRow
						? [
								{
									id: activityRow.id,
									title: activityRow.name,
									type: activityRow.category,
									dateStart: (
										firstSession?.startsAt ??
										projectRow.startDate
									).toISOString(),
									dateEnd: (
										lastSession?.endsAt ??
										projectRow.endDate
									).toISOString(),
									durationMinutes: Math.round(
										(activityRow.workload ?? 1) * 60,
									),
								},
							]
						: [],
					event: {
						name: projectRow.name,
						startDate: projectRow.startDate.toISOString(),
						endDate: projectRow.endDate.toISOString(),
						institution: settings.issuer.institution,
						edition: settings.issuer.edition,
						acronym: settings.issuer.acronym,
						modality: settings.issuer.modality,
					},
					reception: [],
					overrides: {},
				},
				signatures: art,
			});
			return {
				base64: Buffer.from(bytes).toString("base64"),
				fileName: "certificado-amostra.pdf",
			};
		}),

	getCertificateIssuancePreview: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateIssueScopeSchema,
				activityId: z.uuid().optional().nullable(),
				query: z.string().trim().max(200).optional(),
				page: z.coerce.number().int().min(1).default(1),
				pageSize: z.coerce.number().int().min(1).max(100).default(10),
				sort: z
					.enum(certificateCandidateSortOptions)
					.default("name_asc"),
				/** Recorte por situação: a tabela pagina no servidor. */
				eligibility: z
					.enum(certificateCandidateEligibilityFilterOptions)
					.default("all"),
			}),
		)
		.query(async ({ input, ctx }) => {
			const projectRow = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const preview = await buildCertificateCandidates({
				eventId: input.projectId,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId,
				sort: input.sort,
			});
			const settings = parseCertificateSettings(
				projectRow.certificateSettings,
			);
			const templateRow = await db.query.documentTemplate.findFirst({
				where: and(
					eq(documentTemplate.projectId, input.projectId),
					eq(documentTemplate.kind, `certificate_${input.kind}`),
					eq(
						documentTemplate.scope,
						templateScopeForIssueScope(input.scope),
					),
				),
			});
			const layout =
				templateRow?.layout ??
				buildStarterCertificateLayout({
					kind: input.kind,
					scope: templateScopeForIssueScope(input.scope),
					settings,
					eventName: projectRow.name,
				});
			const { preflightCertificateLayout } =
				await import("../certificates/pdf");
			const sampleCode = "ABCDEFGHJKLM";
			const verificationUrl = `${appUrl}/validar/${sampleCode}`;

			const enrich = async (candidates: CertificateCandidate[]) => {
				if (candidates.length === 0) return candidates;
				// Só os candidatos da página precisam de form fields e
				// preflight de layout; antes isso rodava para todos.
				const formFieldsByParticipant = await loadSnapshotFormFields(
					candidates.map((candidate) => candidate.participantId),
				);
				return Promise.all(
					candidates.map(async (candidate) => {
						try {
							const checks = await preflightCertificateLayout({
								layout,
								snapshot: {
									holderName: candidate.holderName,
									workloadMinutes: candidate.workloadMinutes,
									roleLabel: candidate.roleLabel,
									formFields:
										formFieldsByParticipant.get(
											candidate.participantId,
										) ?? {},
									activities: candidate.activities,
									event: {
										name: preview.project.name,
										startDate:
											preview.project.startDate.toISOString(),
										endDate:
											preview.project.endDate.toISOString(),
										institution:
											settings.issuer.institution,
										edition: settings.issuer.edition,
										acronym: settings.issuer.acronym,
										modality: settings.issuer.modality,
									},
									reception: candidate.reception,
									overrides: {},
								},
								code: sampleCode,
								verificationUrl,
								issuedAt: new Date(),
							});
							return {
								...candidate,
								hasOverflow: checks.some(
									(check) => check.truncated,
								),
								overflowElements: checks
									.filter((check) => check.truncated)
									.map((check) => check.elementId),
							};
						} catch {
							return {
								...candidate,
								hasOverflow: false,
								overflowElements: [] as string[],
							};
						}
					}),
				);
			};

			const query = input.query?.trim().toLowerCase() ?? "";
			const matched = preview.candidates.filter(
				(candidate) =>
					(input.eligibility === "all" ||
						candidate.eligibility === input.eligibility) &&
					(!query || matchesCertificateSearch(candidate, query)),
			);
			const eligibleTotal = matched.reduce(
				(total, candidate) => total + (candidate.eligible ? 1 : 0),
				0,
			);

			const total = matched.length;
			const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
			const page = Math.min(input.page, pageCount);
			const start = (page - 1) * input.pageSize;
			const pageCandidates = matched.slice(start, start + input.pageSize);
			const candidates = await enrich(pageCandidates);

			return {
				...preview,
				candidates,
				total,
				pageCount,
				page,
				eligibleTotal,
			};
		}),

	listCertificateEligibleUsers: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateIssueScopeSchema,
				activityId: z.uuid().optional().nullable(),
				query: z.string().trim().max(200).optional(),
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
			const query = input.query?.trim().toLowerCase() ?? "";
			return preview.candidates
				.filter(
					(candidate) =>
						candidate.eligible &&
						(!query || matchesCertificateSearch(candidate, query)),
				)
				.map((candidate) => candidate.userId);
		}),

	issueCertificates: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateIssueScopeSchema,
				activityId: z.uuid().optional().nullable(),
				/**
				 * `false` emite sem disparar o aviso por e-mail: a organização
				 * confere o PDF e avisa depois, pela aba Emitidos.
				 */
				notify: z.boolean().default(true),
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
			const result = await issueCertificatesImpl({
				projectId: input.projectId,
				actorUserId: ctx.session.user.id,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId,
				rows: input.rows,
			});

			const projectRow = await db.query.project.findFirst({
				where: eq(project.id, input.projectId),
				columns: { certificateSettings: true },
			});
			const settings = parseCertificateSettings(
				projectRow?.certificateSettings,
			);
			const userIds = [...new Set(result.issuedUserIds)];
			if (
				input.notify &&
				settings.notifications.sendAvailable &&
				userIds.length > 0
			) {
				const recipients = await db.query.user.findMany({
					where: inArray(user.id, userIds),
					columns: { id: true, email: true },
				});
				await Promise.all(
					recipients.map((recipient) =>
						notifyCertificatesAvailable({
							eventId: input.projectId,
							userId: recipient.id,
							issuanceBatchId: result.batchId,
							to: recipient.email,
						}),
					),
				);
			}

			const minimumUserIds = [...new Set(result.minimumNotMetUserIds)];
			if (
				settings.minimumWorkload.notify &&
				settings.notifications.sendMinimumNotMet &&
				minimumUserIds.length > 0
			) {
				const recipients = await db.query.user.findMany({
					where: inArray(user.id, minimumUserIds),
					columns: { id: true, email: true },
				});
				await Promise.all(
					recipients.map((recipient) =>
						notifyMinimumWorkloadNotMet({
							eventId: input.projectId,
							userId: recipient.id,
							to: recipient.email,
						}),
					),
				);
			}

			return result;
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
				// Atividades canceladas não emitem certificado; listá-las
				// também duplicava nomes quando uma cópia era cancelada.
				where: and(
					eq(activity.projectId, input.projectId),
					isNull(activity.cancelledAt),
				),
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
				scope: certificateIssueScopeSchema.optional(),
				activityId: z.uuid().optional(),
				query: z.string().trim().max(200).optional(),
				page: z.coerce.number().int().min(1).default(1),
				pageSize: z.coerce.number().int().min(1).max(100).default(10),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const where = issuedCertificatesFilter(input);

			const totalRows = await db
				.select({ amount: count() })
				.from(eventCertificate)
				.where(where);
			const total = totalRows[0]?.amount ?? 0;
			const pageCount = Math.max(1, Math.ceil(total / input.pageSize));
			const page = Math.min(input.page, pageCount);

			const certificates = await db.query.eventCertificate.findMany({
				where,
				with: {
					user: { columns: { id: true, name: true } },
					activity: { columns: { id: true, name: true } },
				},
				orderBy: desc(eventCertificate.issuedAt),
				limit: input.pageSize,
				offset: (page - 1) * input.pageSize,
			});

			// O aviso por e-mail é por pessoa + lote de emissão: a tabela mostra
			// o estado de cada linha para a organização saber o que já saiu.
			const state = await loadCertificateNotificationState(
				input.projectId,
				certificateNotificationTargets(certificates),
			);

			return {
				certificates,
				total,
				page,
				pageCount,
				notified: Object.fromEntries(
					[...state].map(([id, row]) => [
						id,
						{
							status: row.status,
							sentAt: row.sentAt?.toISOString() ?? null,
						},
					]),
				),
			};
		}),

	/**
	 * Quantos avisos de "certificados disponíveis" faltam sair no filtro atual.
	 *
	 * Conta pares pessoa + lote sem nenhuma linha na fila — o que a aba Emitidos
	 * mostra como "não avisado". Quem emitiu sem avisar confere o PDF e manda o
	 * e-mail depois, sem precisar reemitir.
	 */
	countPendingCertificateNotifications: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema.optional(),
				scope: certificateIssueScopeSchema.optional(),
				activityId: z.uuid().optional(),
				query: z.string().trim().max(200).optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const rows = await db
				.select({
					userId: eventCertificate.userId,
					issuanceBatchId: eventCertificate.issuanceBatchId,
				})
				.from(eventCertificate)
				.where(issuedCertificatesFilter(input))
				.groupBy(
					eventCertificate.userId,
					eventCertificate.issuanceBatchId,
				);
			const targets = certificateNotificationTargets(rows);
			const state = await loadCertificateNotificationState(
				input.projectId,
				targets,
			);
			const pending = targets.filter(
				(target) => !state.has(certificateTargetId(target)),
			);
			return { pending: pending.length, total: targets.length };
		}),

	/**
	 * Envia o aviso de certificados disponíveis que ficou para depois.
	 *
	 * Sem `resend`, quem já tem linha na fila fica de fora: a emissão sem aviso
	 * e o aviso posterior nunca duplicam e-mail, e a mesma rodada pode ser
	 * repetida à vontade. Com `resend`, a chave ganha um id novo — é o "avisar
	 * de novo" de quem perdeu a mensagem, o único caminho que reenvia para quem
	 * já recebeu.
	 */
	notifyIssuedCertificates: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				/** Filtro da aba Emitidos; ignorado quando `targets` vem. */
				kind: certificateKindSchema.optional(),
				scope: certificateIssueScopeSchema.optional(),
				activityId: z.uuid().optional(),
				query: z.string().trim().max(200).optional(),
				targets: z
					.array(
						z.object({
							userId: z.uuid(),
							issuanceBatchId: z.uuid(),
						}),
					)
					.min(1)
					.max(2000)
					.optional(),
				resend: z.boolean().default(false),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const settings = parseCertificateSettings(row.certificateSettings);
			if (!settings.notifications.sendAvailable) {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Os avisos de certificados estão desligados neste evento.",
				});
			}

			const requested = input.targets
				? certificateNotificationTargets(input.targets)
				: null;
			const issued = await db
				.select({
					userId: eventCertificate.userId,
					issuanceBatchId: eventCertificate.issuanceBatchId,
				})
				.from(eventCertificate)
				.where(
					requested
						? and(
								issuedCertificatesFilter({
									projectId: input.projectId,
								}),
								inArray(eventCertificate.userId, [
									...new Set(
										requested.map(
											(target) => target.userId,
										),
									),
								]),
							)
						: issuedCertificatesFilter(input),
				)
				.groupBy(
					eventCertificate.userId,
					eventCertificate.issuanceBatchId,
				);
			const available = certificateNotificationTargets(issued);
			// Pedido explícito só vale para quem realmente tem certificado
			// válido neste evento; o resto é ruído do cliente.
			const allowed = new Set(available.map(certificateTargetId));
			const targets = requested
				? requested.filter((target) =>
						allowed.has(certificateTargetId(target)),
					)
				: available;

			const state = input.resend
				? new Map<string, never>()
				: await loadCertificateNotificationState(
						input.projectId,
						targets,
					);
			const sending = targets.filter(
				(target) => !state.has(certificateTargetId(target)),
			);
			const skipped = targets.length - sending.length;
			if (sending.length === 0) {
				return { notified: 0, withoutEmail: 0, skipped };
			}

			const recipients = await db.query.user.findMany({
				where: inArray(user.id, [
					...new Set(sending.map((target) => target.userId)),
				]),
				columns: { id: true, email: true },
			});
			const emails = new Map(
				recipients.flatMap((recipient) => {
					const email = recipient.email?.trim();
					return email ? [[recipient.id, email] as const] : [];
				}),
			);

			const resendId = input.resend ? randomUUID() : undefined;
			let notified = 0;
			let withoutEmail = 0;
			for (const target of sending) {
				const to = emails.get(target.userId);
				if (!to) {
					withoutEmail += 1;
					continue;
				}
				await notifyCertificatesAvailable({
					eventId: input.projectId,
					userId: target.userId,
					issuanceBatchId: target.issuanceBatchId,
					to,
					resendId,
				});
				notified += 1;
			}

			await db.transaction((tx) =>
				recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.notifications_sent",
					metadata: {
						notified,
						withoutEmail,
						skipped,
						resend: input.resend,
						resendId: resendId ?? null,
					},
				}),
			);

			return { notified, withoutEmail, skipped };
		}),

	startCertificateExport: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema.optional(),
				scope: certificateIssueScopeSchema.optional(),
				activityId: z.uuid().optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return startCertificateExport({
				projectId: input.projectId,
				actorUserId: ctx.session.user.id,
				filter: {
					kind: input.kind,
					scope: input.scope,
					activityId: input.activityId,
				},
			});
		}),

	getCertificateExportStatus: protectedProcedure
		.input(z.object({ exportId: z.uuid() }))
		.query(async ({ input, ctx }) => {
			const exportRow = await getCertificateExport(input.exportId);
			if (!exportRow) {
				throw new TRPCError({
					code: "NOT_FOUND",
					message: "Exportação não encontrada.",
				});
			}
			await requireProjectPermission(
				exportRow.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return {
				id: exportRow.id,
				status: exportRow.status,
				total: exportRow.total,
				completed: exportRow.completed,
				failed: exportRow.failed,
				error: exportRow.error,
				expiresAt: exportRow.expiresAt,
			};
		}),

	exportCertificatesCsv: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema.optional(),
				scope: certificateIssueScopeSchema.optional(),
				activityId: z.uuid().optional(),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return exportCertificatesCsv({
				projectId: input.projectId,
				filter: {
					kind: input.kind,
					scope: input.scope,
					activityId: input.activityId,
				},
			});
		}),

	/**
	 * Emissão pelo próprio titular. Só no modo `on_demand` e com o evento
	 * arquivado; a carga e o nome saem do servidor, nunca do cliente.
	 */
	issueMyCertificate: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				kind: certificateKindSchema,
				scope: certificateIssueScopeSchema,
				activityId: z.uuid().optional().nullable(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			if (input.scope === "activity" && !input.activityId) {
				throw new TRPCError({
					code: "BAD_REQUEST",
					message: "Atividade obrigatória no escopo por atividade.",
				});
			}
			const limit = await checkSelfIssueRateLimit(ctx.session.user.id);
			if (!limit.success) {
				throw new TRPCError({
					code: "TOO_MANY_REQUESTS",
					message:
						"Você emitiu muitos certificados em pouco tempo. Tente novamente mais tarde.",
				});
			}
			return issueMyCertificateImpl({
				projectId: input.projectId,
				userId: ctx.session.user.id,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activityId,
			});
		}),

	/**
	 * O que o próprio titular pode emitir neste evento, com carga e motivo de
	 * inelegibilidade. Leitura apenas: a emissão é `issueMyCertificate`.
	 */
	getMyCertificateOffer: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.query(async ({ input, ctx }) =>
			buildHolderCertificateOffer({
				projectId: input.projectId,
				userId: ctx.session.user.id,
			}),
		),

	/**
	 * Quantos convites a próxima rodada alcançaria, antes de enviar. Mesma
	 * conta da rodada de verdade — a organização confirma com números na mão.
	 */
	getCertificateInvitationPreview: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.query(async ({ input, ctx }) => {
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const settings = parseCertificateSettings(row.certificateSettings);
			if (settings.issuance.mode !== "on_demand") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Este evento emite pela organização; não há convite a enviar.",
				});
			}
			assertCertificateArchiveGate(row);
			const plan = await buildCertificateInvitationPlan({
				eventId: input.projectId,
			});
			return { counts: plan.counts };
		}),

	/**
	 * Convida quem tem documento a emitir. Cada rodada tem um id próprio: rodar
	 * de novo depois de corrigir presenças alcança a mesma pessoa, e a mesma
	 * rodada nunca gera duas cópias.
	 */
	sendCertificateInvitations: protectedProcedure
		.input(z.object({ projectId: z.uuid() }))
		.mutation(async ({ input, ctx }) => {
			const row = await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			const settings = parseCertificateSettings(row.certificateSettings);
			if (settings.issuance.mode !== "on_demand") {
				throw new TRPCError({
					code: "PRECONDITION_FAILED",
					message:
						"Este evento emite pela organização; não há convite a enviar.",
				});
			}
			assertCertificateArchiveGate(row);

			const plan = await buildCertificateInvitationPlan({
				eventId: input.projectId,
			});
			const invitationBatchId = randomUUID();

			// Só quem tem e-mail recebe; o resto entra no log para a
			// organização saber quantas pessoas ficaram de fora.
			const contacts = await loadNotificationRecipients(
				plan.recipients.map((recipient) => recipient.participantId),
			);
			const recipients = plan.recipients.flatMap((recipient) => {
				const to = contacts.get(recipient.participantId);
				return to ? [{ userId: recipient.userId, to }] : [];
			});
			const withoutEmail = plan.recipients.length - recipients.length;

			await db.transaction((tx) =>
				recordEvent(tx, {
					projectId: input.projectId,
					actorUserId: ctx.session.user.id,
					type: "certificate.invitations_sent",
					metadata: {
						invitationBatchId,
						invited: recipients.length,
						withoutEmail,
						counts: plan.counts,
						notificationsEnabled:
							settings.notifications.sendReadyToIssue,
					},
				}),
			);

			if (
				settings.notifications.sendReadyToIssue &&
				recipients.length > 0
			) {
				await notifyCertificatesReadyToIssue({
					eventId: input.projectId,
					invitationBatchId,
					recipients,
				});
			}

			return {
				invitationBatchId,
				invited: recipients.length,
				withoutEmail,
				counts: plan.counts,
			};
		}),

	/**
	 * Pedido de revisão da própria carga. O pedido não mexe em nada: a
	 * organização confere a presença e corrige no lugar certo.
	 */
	requestCertificateReview: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				reason: certificateRequestReasonSchema,
				activityId: z.uuid().optional().nullable(),
				message: certificateRequestMessageSchema.optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			const result = await createCertificateReviewRequest({
				projectId: input.projectId,
				userId: ctx.session.user.id,
				reason: input.reason,
				activityId: input.activityId,
				message: input.message,
			});
			// Duplo clique não gera segundo aviso: o pedido é o mesmo e o
			// e-mail é idempotente por pedido + organizador.
			if (result.created) {
				void notifyCertificateRequestReceived({
					eventId: input.projectId,
					requestId: result.requestId,
				});
			}
			return result;
		}),

	listCertificateRequests: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				status: certificateRequestStatusSchema.default("open"),
				page: z.number().int().min(1).default(1),
				pageSize: z.number().int().min(1).max(50).default(20),
			}),
		)
		.query(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return listCertificateReviewRequests(input);
		}),

	resolveCertificateRequest: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				requestId: z.uuid(),
				status: z.enum(["resolved", "dismissed"]),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return resolveCertificateReviewRequest({
				projectId: input.projectId,
				requestId: input.requestId,
				actorUserId: ctx.session.user.id,
				status: input.status,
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

	reissueCertificate: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				certificateId: z.uuid(),
				holderName: z.string().trim().min(1).max(240).optional(),
				workloadMinutes: z.number().int().min(0).optional(),
				roleLabel: z.string().trim().max(80).optional(),
				activityTitle: z.string().trim().max(240).optional(),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectPermission(
				input.projectId,
				ctx.session.user.id,
				"certificates.manage",
			);
			return reissueCertificateImpl({
				projectId: input.projectId,
				certificateId: input.certificateId,
				actorUserId: ctx.session.user.id,
				overrides: {
					holderName: input.holderName,
					workloadMinutes: input.workloadMinutes,
					roleLabel: input.roleLabel,
					activityTitle: input.activityTitle,
				},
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

	/**
	 * Reabre as regras de emissão de um evento selado. Só o dono: revoga todos
	 * os certificados ativos na mesma transação e não tem volta.
	 */
	reopenCertificationSeal: protectedProcedure
		.input(
			z.object({
				projectId: z.uuid(),
				reason: z.string().trim().min(10).max(500),
			}),
		)
		.mutation(async ({ input, ctx }) => {
			await requireProjectOwner(input.projectId, ctx.session.user.id);
			return reopenCertificationSealImpl({
				projectId: input.projectId,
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

			const relatedCertificates =
				await db.query.eventCertificate.findMany({
					where: and(
						eq(eventCertificate.projectId, row.projectId),
						eq(eventCertificate.userId, row.userId),
						eq(eventCertificate.kind, row.kind),
						isNull(eventCertificate.revokedAt),
					),
					columns: {
						id: true,
						code: true,
						kind: true,
						scope: true,
						activityId: true,
						snapshot: true,
					},
				});
			const workloadSummary = buildWorkloadSummary(relatedCertificates);
			const workloadInfo = row.revokedAt
				? null
				: (workloadSummary.byCertificateId[row.id] ?? null);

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
				workload: workloadInfo
					? {
							relationship: workloadInfo.relationship,
							officialMinutes: workloadInfo.officialMinutes,
							officialCertificateCode:
								workloadInfo.officialCertificateCode
									? groupCertificateCode(
											workloadInfo.officialCertificateCode,
										)
									: null,
						}
					: null,
				issuedAt: row.issuedAt.toISOString(),
				event: {
					name: row.project.name,
					startDate: row.project.startDate.toISOString(),
					endDate: row.project.endDate.toISOString(),
					institution: settings.issuer.institution,
				},
				formFields,
				supersededByCode,
				seal: {
					sealedAt: row.sealedAt?.toISOString() ?? null,
					kind: row.sealKind,
					pdfSha256: row.pdfSha256,
					warnings: row.sealWarnings,
					identity: await describeSigningIdentity(),
					certificateUrl: "/api/signing-certificate",
				},
			};
		}),
});

/**
 * Identidade do selo, para a página de verificação.
 *
 * Devolve `null` em vez de lançar: a verificação pública não pode quebrar
 * porque o servidor está sem P12 configurado. O certificado selado continua
 * verificável pelo hash; o que falta é o nome de quem selou.
 */
async function describeSigningIdentity() {
	try {
		const identity = await loadSigningIdentity();
		if (!identity) return null;
		return {
			commonName: identity.commonName,
			fingerprintSha256: identity.fingerprintSha256,
			kind: identity.kind,
			notAfter: identity.notAfter.toISOString(),
		};
	} catch {
		return null;
	}
}
