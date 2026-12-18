import { randomUUID } from "node:crypto";

import {
	defaultCertificateSettings,
	type CertificateSettings,
} from "@verific/drizzle/certificate-settings";
import { and, eq, inArray, isNull } from "@verific/drizzle/orm";
import {
	activity,
	activitySession,
	certificateRequest,
	eventCertificate,
	formAnswer,
	formField,
	formSection,
	formVersion,
	participant,
	participantCheckin,
	participantOnActivity,
	project,
	sessionAttendance,
	speaker,
	speakerOnActivity,
	user,
} from "@verific/drizzle/schema";
import {
	addDays,
	addMinutes,
	insertInChunks,
	SEED_EMAIL_DOMAIN,
	type SeedDb,
} from "@verific/drizzle/seed/utils";
import { DEFAULT_TIME_ZONE, dayKey, zonedInstant } from "@verific/drizzle/time";

import { issueCertificates, revokeCertificate } from "../certificates/issue";

/**
 * Evento de teste das regras de certificado, com um titular por cenário.
 *
 * Cobre o que a emissão decide: piso da recepção, carga mínima, certificado
 * por atividade liberado só em parte das atividades, monitoria/palestra,
 * escopo de recepção, sobreposição restrita (um documento por pessoa e
 * tipo, nas duas ordens), revogação,
 * reemissão, pedido de revisão da carga, campo novo depois da inscrição e
 * nome longo no PDF.
 *
 * Nada de aleatoriedade: cada presença é escrita à mão, porque o cenário é o
 * dado. Reexecutar apaga o evento anterior (mesma `url`) e as contas
 * `@seed.verific.test` que ele criou.
 */

export const CERTIFICATE_SEED_URL = "seed-certificados";
const EVENT_NAME = "Semana de Testes em Certificados";
const DAY_COUNT = 3;
/** Carga mínima do evento, em minutos: 8h. */
const MINIMUM_WORKLOAD_MINUTES = 8 * 60;
/** Crédito de recepção por dia com check-in ou presença. */
const RECEPTION_MINUTES_PER_DAY = 60;

const COURSES = [
	"Ciência da Computação",
	"Engenharia da Computação",
	"Sistemas de Informação",
	"Matemática",
] as const;

type ActivityKey =
	| "workshop"
	| "keynote"
	| "course"
	| "roundtable"
	| "unloaded";
type ActivityCategory = NonNullable<typeof activity.$inferInsert.category>;
type Role = NonNullable<typeof participantOnActivity.$inferInsert.role>;
type CertificateKind = "participant" | "monitor" | "speaker";

interface ActivityPlan {
	key: ActivityKey;
	name: string;
	category: ActivityCategory;
	/** Carga declarada em horas; `null` = só as sessões somam horas. */
	workloadHours: number | null;
	/** Emite certificado de participação por atividade? */
	perActivityCertificate: boolean;
	sessions: Array<{ day: number; start: string; end: string }>;
}

const ACTIVITY_PLANS: ActivityPlan[] = [
	{
		key: "workshop",
		name: "Oficina de Emissão de Certificados",
		category: "workshop",
		workloadHours: 4,
		perActivityCertificate: true,
		sessions: [
			{ day: 0, start: "09:00", end: "11:00" },
			{ day: 1, start: "09:00", end: "11:00" },
		],
	},
	{
		key: "keynote",
		name: "Palestra de Abertura",
		category: "lecture",
		workloadHours: 2,
		perActivityCertificate: true,
		sessions: [{ day: 0, start: "19:00", end: "21:00" }],
	},
	{
		key: "course",
		name: "Minicurso de Banco de Dados",
		category: "course",
		workloadHours: 6,
		perActivityCertificate: true,
		sessions: [
			{ day: 1, start: "14:00", end: "17:00" },
			{ day: 2, start: "14:00", end: "17:00" },
		],
	},
	{
		key: "roundtable",
		name: "Mesa-redonda sobre Carreira",
		category: "round-table",
		workloadHours: 2,
		// Sem certificado por atividade: só entra no total do evento.
		perActivityCertificate: false,
		sessions: [{ day: 2, start: "09:00", end: "11:00" }],
	},
	{
		key: "unloaded",
		name: "Seminário sem Carga Declarada",
		category: "seminar",
		// Sem carga declarada: as horas saem da soma das sessões (90 min).
		workloadHours: null,
		perActivityCertificate: false,
		sessions: [{ day: 2, start: "19:00", end: "20:30" }],
	},
];

interface PersonaPlan {
	/** Prefixo do e-mail (`<slug>@seed.verific.test`). */
	slug: string;
	/** Nome da conta, quando não é a conta do dono. */
	name?: string;
	/** `true` = usa a conta do dono do evento (a que você loga). */
	reuseOwner?: boolean;
	/** Nome impresso no certificado, diferente do nome da conta. */
	displayName?: string | null;
	/** O que este titular demonstra. */
	scenario: string;
	/** Dias do evento com check-in no credenciamento. */
	checkedInDays: number[];
	enrollments: Array<{ activity: ActivityKey; role?: Role }>;
	/** Presenças registradas; sem `sessions`, todas as sessões. */
	attendance: Array<{ activity: ActivityKey; sessions?: number[] }>;
	/** Saídas antecipadas (checkout), por atividade e índice da sessão. */
	checkout?: Array<{ activity: ActivityKey; session: number }>;
	speaksAt?: ActivityKey;
}

const PERSONAS: PersonaPlan[] = [
	{
		slug: "completo",
		reuseOwner: true,
		displayName: null,
		scenario:
			"Você: oficina + palestra, check-in nos 3 dias (540 min). Nada emitido — dá para testar o card do titular, a conferência dos dados e cada escopo.",
		checkedInDays: [0, 1, 2],
		enrollments: [{ activity: "workshop" }, { activity: "keynote" }],
		attendance: [{ activity: "workshop" }, { activity: "keynote" }],
		checkout: [{ activity: "workshop", session: 1 }],
	},
	{
		slug: "abaixo-do-minimo",
		name: "Ana Abaixo do Mínimo",
		scenario:
			"Só a palestra e um check-in (180 min): o geral fica abaixo dos 480 min, mas o certificado da palestra por atividade continua liberado.",
		checkedInDays: [0],
		enrollments: [{ activity: "keynote" }],
		attendance: [{ activity: "keynote" }],
	},
	{
		slug: "so-credenciamento",
		name: "Bruno Só Credenciamento",
		scenario:
			"Check-in no primeiro dia e nenhuma atividade assistida: o piso da recepção descarta as horas, então não há documento nenhum.",
		checkedInDays: [0],
		enrollments: [],
		attendance: [],
	},
	{
		slug: "faltou",
		name: "Carla Faltou nas Atividades",
		scenario:
			"Inscrita no minicurso e na mesa-redonda, sem presença: aparece como atividade não contabilizada e tem pedido de revisão aberto.",
		checkedInDays: [],
		enrollments: [{ activity: "course" }, { activity: "roundtable" }],
		attendance: [],
	},
	{
		slug: "pedido-resolvido",
		name: "Diego Pedido Resolvido",
		scenario:
			"Mesmo caso da Carla, mas o pedido de revisão já foi resolvido pela organização (fila de pedidos com histórico).",
		checkedInDays: [],
		enrollments: [{ activity: "roundtable" }],
		attendance: [],
	},
	{
		slug: "monitora",
		name: "Elisa Monitora",
		scenario:
			"Monitora a oficina e assiste à palestra: certificado de monitoria por atividade (240 min), sem somar presença de monitor à carga.",
		checkedInDays: [0, 1],
		enrollments: [
			{ activity: "workshop", role: "monitor" },
			{ activity: "keynote", role: "participant" },
		],
		attendance: [{ activity: "keynote" }],
	},
	{
		slug: "palestrante",
		name: "Fábio Palestrante",
		scenario:
			"Palestrante da abertura (vínculo no participante) e inscrito na oficina: certificado de palestra por atividade, além do de participação.",
		checkedInDays: [0, 1],
		enrollments: [{ activity: "workshop", role: "participant" }],
		attendance: [{ activity: "workshop" }],
		speaksAt: "keynote",
	},
	{
		slug: "ja-emitiu-geral",
		name: "Gabriela Já Emitiu o Geral",
		scenario:
			"Já tem o certificado geral (780 min) emitido pela organização: os escopos por atividade e a recepção aparecem bloqueados pela sobreposição restrita.",
		checkedInDays: [0, 1, 2],
		enrollments: [{ activity: "workshop" }, { activity: "course" }],
		attendance: [{ activity: "workshop" }, { activity: "course" }],
	},
	{
		slug: "so-atividade-emitida",
		name: "Heitor Só Atividade Emitida",
		scenario:
			"Tem só o certificado da oficina emitido: o total do evento aparece bloqueado, porque os dois documentos somam as mesmas horas.",
		checkedInDays: [0, 1],
		enrollments: [{ activity: "workshop" }, { activity: "course" }],
		attendance: [{ activity: "workshop" }, { activity: "course" }],
	},
	{
		slug: "total-bloqueado",
		name: "Isabel Total Bloqueado",
		scenario:
			"Tem o certificado da oficina e tenta o total do evento: a emissão é recusada, porque o total cobriria as mesmas horas.",
		checkedInDays: [0, 1, 2],
		enrollments: [{ activity: "workshop" }, { activity: "course" }],
		attendance: [{ activity: "workshop" }, { activity: "course" }],
	},
	{
		slug: "revogado",
		name: "João Certificado Revogado",
		scenario:
			"Geral emitido e revogado por correção de presença: o código fica como revogado e a pessoa volta a ser elegível para reemitir.",
		checkedInDays: [0, 1, 2],
		enrollments: [{ activity: "workshop" }, { activity: "course" }],
		attendance: [{ activity: "workshop" }, { activity: "course" }],
		checkout: [{ activity: "course", session: 1 }],
	},
	{
		slug: "nome-comprido",
		name: "Maria Fernanda de Albuquerque Nascimento e Silva dos Santos Pereira",
		displayName:
			"Maria Fernanda de Albuquerque Nascimento e Silva dos Santos Pereira Cavalcanti de Oliveira",
		scenario:
			"Nome por evento muito longo (87 caracteres) e certificado já emitido: testa quebra de linha e corte no PDF.",
		checkedInDays: [0, 1, 2],
		enrollments: [{ activity: "workshop" }, { activity: "course" }],
		attendance: [{ activity: "workshop" }, { activity: "course" }],
	},
	{
		slug: "sem-carga-declarada",
		name: "Larissa Sem Carga Declarada",
		scenario:
			"Só o seminário sem carga declarada (90 min de sessão + 60 de recepção): mostra o fallback de horas pelas sessões e a carga mínima no total.",
		checkedInDays: [2],
		enrollments: [{ activity: "unloaded" }],
		attendance: [{ activity: "unloaded" }],
	},
];

const REGISTRATION_FIELDS = [
	{
		key: "matricula",
		label: "Matrícula",
		type: "text",
		required: true,
	},
	{
		key: "curso",
		label: "Curso",
		type: "select_single",
		required: true,
		options: [...COURSES],
	},
	{
		key: "periodo",
		label: "Período",
		type: "select_single",
		required: false,
		options: ["1", "2", "3", "4", "5", "6", "7", "8"],
	},
] as const satisfies Array<
	Pick<
		typeof formField.$inferInsert,
		"key" | "label" | "type" | "required" | "options"
	>
>;

export interface CertificateSeedOptions {
	/** Conta que fica como dona do evento; precisa existir. */
	ownerEmail: string;
	/** Base das datas (as sessões ficam no passado). */
	refDate: Date;
	/**
	 * Emite os certificados de exemplo (sela o evento). `false` deixa o evento
	 * sem nenhuma emissão, com as regras ainda editáveis.
	 */
	issue?: boolean;
}

export interface CertificateSeedResult {
	projectId: string;
	url: string;
	name: string;
	ownerId: string;
	ownerEmail: string;
	participants: number;
	activities: number;
	sessions: number;
	attendances: number;
	checkins: number;
	certificates: number;
	requests: number;
	sealedAt: Date | null;
	scenarios: Array<{ name: string; scenario: string }>;
}

interface SessionRow {
	id: string;
	activityId: string;
	startsAt: Date;
	endsAt: Date;
}

export async function seedCertificateEvent(
	db: SeedDb,
	options: CertificateSeedOptions,
): Promise<CertificateSeedResult> {
	const owner = await db.query.user.findFirst({
		where: eq(user.email, options.ownerEmail),
		columns: { id: true, name: true, email: true },
	});
	if (!owner) {
		throw new Error(
			`Conta ${options.ownerEmail} não encontrada neste banco. Informe um e-mail existente com --email.`,
		);
	}

	const startDate = addDays(options.refDate, -45);
	// Fim exclusivo, como no resto do app: meia-noite depois do último dia.
	const endDate = addDays(startDate, DAY_COUNT);
	const dayStart = (day: number) =>
		dayKey(addDays(startDate, day), DEFAULT_TIME_ZONE);
	const at = (day: number, time: string) =>
		zonedInstant(dayStart(day), time, DEFAULT_TIME_ZONE);

	const projectId = randomUUID();
	const activityRows = ACTIVITY_PLANS.map((plan) => ({
		plan,
		id: randomUUID(),
	}));
	const activityIdByKey = new Map<ActivityKey, string>(
		activityRows.map(({ plan, id }) => [plan.key, id]),
	);
	const activityId = (key: ActivityKey) => {
		const id = activityIdByKey.get(key);
		if (!id) throw new Error(`Atividade ${key} não foi criada.`);
		return id;
	};

	const settings: CertificateSettings = {
		...defaultCertificateSettings(),
		issuance: { mode: "on_demand" },
		issuer: {
			institution:
				"Instituto de Computação da Universidade Federal de Alagoas",
			institutionArticle: "O",
			edition: "8ª",
			acronym: "Secomp",
			modality: "presencial",
		},
		reception: {
			mode: "fixed",
			fixedMinutesPerDay: RECEPTION_MINUTES_PER_DAY,
			periods: [],
			requiresActivity: true,
		},
		minimumWorkload: {
			enabled: true,
			minutes: MINIMUM_WORKLOAD_MINUTES,
			notify: true,
		},
		publicPage: {
			nameMode: "masked",
			allowedFormFieldKeys: ["curso"],
			maskedFormFieldKeys: [],
		},
		speakerMode: "per_activity",
		monitorMode: "per_activity",
		perActivityParticipantActivityIds: ACTIVITY_PLANS.filter(
			(plan) => plan.perActivityCertificate,
		).map((plan) => activityId(plan.key)),
		overlapPolicy: "block",
		nameEdit: { allowParticipantEdit: true },
		// O titular corrige o curso na conferência. Matrícula fica travada e o
		// CPF (campo criado depois da inscrição) é preenchível por estar vazio.
		confirmation: { editableFieldKeys: ["curso"] },
	};

	const personas = PERSONAS.map((plan, index) => ({
		plan,
		userId: plan.reuseOwner ? owner.id : randomUUID(),
		name: plan.reuseOwner
			? owner.name
			: (plan.name ?? `Titular ${index + 1}`),
		email: plan.reuseOwner
			? owner.email
			: `${plan.slug}@${SEED_EMAIL_DOMAIN}`,
	}));
	const userIdOf = (slug: string) => {
		const persona = personas.find((item) => item.plan.slug === slug);
		if (!persona) throw new Error(`Cenário ${slug} não existe.`);
		return persona.userId;
	};
	const seedUsers = personas
		.filter((persona) => !persona.plan.reuseOwner)
		.map((persona) => ({
			id: persona.userId,
			name: persona.name,
			email: persona.email,
			emailVerified: true,
			publicEmail: persona.email,
		}));

	const counts = await db.transaction(async (tx) => {
		// Reexecução: apaga o evento anterior e as contas que este seed criou.
		// Respostas travam campos/versões e presenças travam atividades, então
		// a ordem importa (as FKs `restrict` do banco).
		const previous = await tx.query.project.findFirst({
			where: eq(project.url, CERTIFICATE_SEED_URL),
			columns: { id: true },
		});
		if (previous) {
			await tx
				.delete(certificateRequest)
				.where(eq(certificateRequest.projectId, previous.id));
			await tx
				.delete(eventCertificate)
				.where(eq(eventCertificate.projectId, previous.id));
			await tx
				.delete(formAnswer)
				.where(eq(formAnswer.projectId, previous.id));
			await tx
				.delete(activity)
				.where(eq(activity.projectId, previous.id));
			await tx.delete(project).where(eq(project.id, previous.id));
		}
		if (seedUsers.length > 0) {
			await tx.delete(user).where(
				inArray(
					user.email,
					seedUsers.map((item) => item.email),
				),
			);
		}

		await tx.insert(project).values({
			id: projectId,
			name: EVENT_NAME,
			description:
				"Evento semeado para testar emissão de certificados: um titular por regra de borda. Pode apagar sem medo.",
			url: CERTIFICATE_SEED_URL,
			address:
				"Instituto de Computação — Universidade Federal de Alagoas",
			// Arquivado: a emissão exige o arquivamento, e as datas já passaram.
			isArchived: true,
			isRegistrationEnabled: false,
			startDate,
			endDate,
			ownerId: owner.id,
			certificateSettings: settings,
		});
		if (seedUsers.length > 0) {
			await tx.insert(user).values(seedUsers);
		}

		// Formulário publicado na época das inscrições (versão 1) e uma versão
		// nova publicada depois delas: o CPF obrigatório da versão 2 não foi
		// respondido por ninguém, e é o que o diálogo de conferência do titular
		// passa a pedir antes de emitir.
		const formVersionId = randomUUID();
		const formSectionId = randomUUID();
		const fields = REGISTRATION_FIELDS.map((field, order) => ({
			id: randomUUID(),
			formVersionId,
			projectId,
			sectionId: formSectionId,
			order,
			key: field.key,
			label: field.label,
			type: field.type,
			required: field.required,
			options: "options" in field ? [...field.options] : null,
		}));
		await tx.insert(formVersion).values({
			id: formVersionId,
			projectId,
			version: 1,
			isPublished: true,
			createdBy: owner.id,
			publishedAt: addDays(startDate, -30),
		});
		await tx.insert(formSection).values({
			id: formSectionId,
			formVersionId,
			projectId,
			title: "Dados da inscrição",
			order: 0,
		});
		await tx.insert(formField).values(fields);

		const newerFormVersionId = randomUUID();
		const newerFormSectionId = randomUUID();
		await tx.insert(formVersion).values({
			id: newerFormVersionId,
			projectId,
			version: 2,
			isPublished: true,
			createdBy: owner.id,
			publishedAt: addDays(endDate, 1),
		});
		await tx.insert(formSection).values({
			id: newerFormSectionId,
			formVersionId: newerFormVersionId,
			projectId,
			title: "Dados da inscrição",
			order: 0,
		});
		await tx.insert(formField).values([
			...fields.map((field) => ({
				...field,
				id: randomUUID(),
				formVersionId: newerFormVersionId,
				sectionId: newerFormSectionId,
			})),
			{
				id: randomUUID(),
				formVersionId: newerFormVersionId,
				projectId,
				sectionId: newerFormSectionId,
				order: fields.length,
				key: "cpf",
				label: "CPF",
				type: "text",
				required: true,
				editableAfterSignup: false,
				helpText: "Campo sensível: não aparece na verificação pública.",
			},
			{
				id: randomUUID(),
				formVersionId: newerFormVersionId,
				projectId,
				sectionId: newerFormSectionId,
				order: fields.length + 1,
				key: "restricao-alimentar",
				label: "Restrição alimentar",
				type: "text",
				required: false,
			},
		]);

		await insertInChunks(
			tx,
			activity,
			activityRows.map(({ plan, id }) => ({
				id,
				projectId,
				name: plan.name,
				description: `Atividade do evento de teste (${plan.category}).`,
				category: plan.category,
				workload: plan.workloadHours,
				participantsLimit: null,
				tolerance: 15,
			})),
		);
		const sessions: SessionRow[] = activityRows.flatMap(({ plan, id }) =>
			plan.sessions.map((session) => ({
				id: randomUUID(),
				activityId: id,
				startsAt: at(session.day, session.start),
				endsAt: at(session.day, session.end),
			})),
		);
		await insertInChunks(tx, activitySession, sessions);

		const participants = personas.map((persona, index) => ({
			id: randomUUID(),
			userId: persona.userId,
			projectId,
			joinedAt: addDays(startDate, -25 + index),
			shortId: randomUUID().replace(/-/g, "").slice(0, 10),
			displayName: persona.plan.displayName ?? null,
		}));
		await insertInChunks(tx, participant, participants);
		await insertInChunks(
			tx,
			formAnswer,
			participants.flatMap((participantRow, index) =>
				fields.map((field, order) => ({
					participantId: participantRow.id,
					fieldId: field.id,
					formVersionId,
					projectId,
					valueText:
						field.key === "matricula"
							? String(10_000_000 + index)
							: field.key === "curso"
								? COURSES[index % COURSES.length]!
								: String((index % 8) + 1),
					fieldSnapshot: {
						key: field.key,
						label: field.label,
						type: field.type,
						required: field.required,
						options: field.options,
						allowOther: false,
					},
					answeredAt: addDays(participantRow.joinedAt, order),
				})),
			),
		);

		// Palestrante com vínculo ao participante: sem ele não há certificado
		// de palestra, só o cartão do palestrante no site.
		const speakerPersonas = personas.flatMap((persona, index) =>
			persona.plan.speaksAt ? [{ persona, index }] : [],
		);
		const speakerRows =
			speakerPersonas.length > 0
				? await tx
						.insert(speaker)
						.values(
							speakerPersonas.map(({ persona, index }) => ({
								name: persona.name,
								title: "Palestrante do evento de teste",
								description:
									"Vínculo criado pelo seed para exercitar o certificado de palestra.",
								email: persona.email,
								participantId: participants[index]!.id,
								projectId,
							})),
						)
						.returning({ id: speaker.id })
				: [];
		await insertInChunks(
			tx,
			speakerOnActivity,
			speakerRows.map((speakerRow, index) => ({
				activityId: activityId(
					speakerPersonas[index]!.persona.plan.speaksAt!,
				),
				speakerId: speakerRow.id,
			})),
		);

		await insertInChunks(
			tx,
			participantOnActivity,
			personas.flatMap((persona, index) =>
				persona.plan.enrollments.map((enrollment) => ({
					participantId: participants[index]!.id,
					activityId: activityId(enrollment.activity),
					role: enrollment.role ?? "participant",
					subscribedAt: addDays(startDate, -20),
				})),
			),
		);

		const attendances = personas.flatMap((persona, index) =>
			persona.plan.attendance.flatMap((entry) => {
				const activitySessions = sessions.filter(
					(session) =>
						session.activityId === activityId(entry.activity),
				);
				const picked = entry.sessions
					? activitySessions.filter((_, position) =>
							entry.sessions!.includes(position),
						)
					: activitySessions;
				return picked.map((session, position) => {
					const checkedOut = persona.plan.checkout?.some(
						(item) =>
							item.activity === entry.activity &&
							item.session === position,
					);
					return {
						sessionId: session.id,
						participantId: participants[index]!.id,
						joinedAt: addMinutes(
							session.startsAt,
							position === 0 ? 0 : 5,
						),
						leftAt: checkedOut
							? addMinutes(session.endsAt, -10)
							: null,
						leftAtByUserId: checkedOut ? owner.id : null,
					};
				});
			}),
		);
		await insertInChunks(tx, sessionAttendance, attendances);

		const checkins = personas.flatMap((persona, index) =>
			persona.plan.checkedInDays.map((day) => ({
				projectId,
				participantId: participants[index]!.id,
				day: dayStart(day),
				checkedInAt: at(day, "08:30"),
				checkedInByUserId: owner.id,
			})),
		);
		await insertInChunks(tx, participantCheckin, checkins);

		const requestPersona = (slug: string) => {
			const index = personas.findIndex((item) => item.plan.slug === slug);
			const persona = personas[index];
			if (!persona) throw new Error(`Cenário ${slug} não existe.`);
			return { persona, participantId: participants[index]!.id };
		};
		const missedCourse = requestPersona("faltou");
		const resolvedRoundtable = requestPersona("pedido-resolvido");
		const requests = [
			{
				projectId,
				participantId: missedCourse.participantId,
				userId: missedCourse.persona.userId,
				activityId: activityId("course"),
				reason: "missing_activity",
				message:
					"Assisti ao minicurso nos dois dias, mas ele não aparece nas minhas horas.",
				status: "open",
				createdAt: addDays(startDate, 10),
			},
			{
				projectId,
				participantId: resolvedRoundtable.participantId,
				userId: resolvedRoundtable.persona.userId,
				activityId: activityId("roundtable"),
				reason: "wrong_hours",
				message: "A mesa-redonda durou 3 horas, não 2.",
				status: "resolved",
				createdAt: addDays(startDate, 8),
				resolvedAt: addDays(startDate, 9),
				resolvedByUserId: owner.id,
			},
		];
		await tx.insert(certificateRequest).values(requests);

		return {
			participants: participants.length,
			attendances: attendances.length,
			checkins: checkins.length,
			requests: requests.length,
		};
	});

	let certificates = 0;
	if (options.issue !== false) {
		const issueFor = async (input: {
			label: string;
			slug: string;
			kind: CertificateKind;
			scope: "event" | "activity";
			activity?: ActivityKey;
		}) => {
			const userId = userIdOf(input.slug);
			const issued = await issueCertificates({
				projectId,
				actorUserId: owner.id,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activity ? activityId(input.activity) : null,
				rows: [{ userId }],
				userId,
			});
			if (issued.issued !== 1) {
				throw new Error(
					`O cenário "${input.label}" não pôde ser emitido: ${issued.issued} emitido(s), ${issued.skipped} ignorado(s). Reveja a presença semeada.`,
				);
			}
			certificates += issued.issued;
		};
		/**
		 * A regra restrita vale nas duas ordens: o total depois de uma parte e
		 * uma parte depois do total. Aqui a emissão tem que sair vazia.
		 */
		const expectBlocked = async (input: {
			label: string;
			slug: string;
			kind: CertificateKind;
			scope: "event" | "activity";
			activity?: ActivityKey;
		}) => {
			const userId = userIdOf(input.slug);
			const issued = await issueCertificates({
				projectId,
				actorUserId: owner.id,
				kind: input.kind,
				scope: input.scope,
				activityId: input.activity ? activityId(input.activity) : null,
				rows: [{ userId }],
				userId,
			});
			if (issued.issued !== 0) {
				throw new Error(
					`O cenário "${input.label}" deveria ser recusado, mas ${issued.issued} certificado(s) saiu(ram).`,
				);
			}
		};

		// Geral emitido pela organização: é a primeira emissão, então sela as
		// regras do evento (a tela de configurações passa a mostrar o selo).
		await issueFor({
			label: "já emitiu o geral",
			slug: "ja-emitiu-geral",
			kind: "participant",
			scope: "event",
		});
		await expectBlocked({
			label: "total emitido bloqueia a atividade",
			slug: "ja-emitiu-geral",
			kind: "participant",
			scope: "activity",
			activity: "workshop",
		});
		await issueFor({
			label: "nome comprido",
			slug: "nome-comprido",
			kind: "participant",
			scope: "event",
		});
		// Só o por atividade: o total fica bloqueado para quem já tem a parte.
		await issueFor({
			label: "só atividade emitida",
			slug: "so-atividade-emitida",
			kind: "participant",
			scope: "activity",
			activity: "workshop",
		});
		// Atividade e depois o total: o total é recusado.
		await issueFor({
			label: "oficina antes do total",
			slug: "total-bloqueado",
			kind: "participant",
			scope: "activity",
			activity: "workshop",
		});
		await expectBlocked({
			label: "atividade emitida bloqueia o total",
			slug: "total-bloqueado",
			kind: "participant",
			scope: "event",
		});
		await issueFor({
			label: "monitoria",
			slug: "monitora",
			kind: "monitor",
			scope: "activity",
			activity: "workshop",
		});
		await issueFor({
			label: "palestra",
			slug: "palestrante",
			kind: "speaker",
			scope: "activity",
			activity: "keynote",
		});
		// Revogação: o código fica como revogado e a pessoa volta a ser elegível.
		await issueFor({
			label: "revogado",
			slug: "revogado",
			kind: "participant",
			scope: "event",
		});

		const revoked = await db.query.eventCertificate.findFirst({
			where: and(
				eq(eventCertificate.projectId, projectId),
				eq(eventCertificate.userId, userIdOf("revogado")),
				eq(eventCertificate.kind, "participant"),
				eq(eventCertificate.scope, "event"),
				isNull(eventCertificate.revokedAt),
			),
			columns: { id: true },
		});
		if (!revoked) {
			throw new Error("Certificado a revogar não encontrado.");
		}
		await revokeCertificate({
			projectId,
			certificateId: revoked.id,
			actorUserId: owner.id,
			reason: "Teste: presença corrigida depois da emissão",
		});
	}

	const sealed = await db.query.project.findFirst({
		where: eq(project.id, projectId),
		columns: { certificationSealedAt: true },
	});

	return {
		projectId,
		url: CERTIFICATE_SEED_URL,
		name: EVENT_NAME,
		ownerId: owner.id,
		ownerEmail: owner.email,
		participants: counts.participants,
		activities: ACTIVITY_PLANS.length,
		sessions: ACTIVITY_PLANS.reduce(
			(total, plan) => total + plan.sessions.length,
			0,
		),
		attendances: counts.attendances,
		checkins: counts.checkins,
		certificates,
		requests: counts.requests,
		sealedAt: sealed?.certificationSealedAt ?? null,
		scenarios: personas.map(({ plan, name }) => ({
			name: plan.reuseOwner ? `${name} (é você)` : name,
			scenario: plan.scenario,
		})),
	};
}
