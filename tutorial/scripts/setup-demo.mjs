// Creates an isolated, fully fictional demo scenario in the DEVELOPMENT
// database only (DATABASE_URL from packages/drizzle/.env — never production):
//
//   - fictional event "Jornada Universitária de Exemplo" (url: tutorial-certificados)
//     configured for self-service issuance (on_demand), with 2 activities,
//     a registration form and a ready certificate template (copied layout from
//     the existing seed event, new ids);
//   - fictional participant "Mariana Alves de Souza" (mariana.tutorial@seed.verific.test)
//     enrolled, with attendance in both activities and check-ins on 2 days;
//   - a better-auth session row for that user, plus the signed cookie value to
//     inject into the browser (printed at the end as JSON).
//
// Re-running is safe: everything tagged with the tutorial slug/emails is
// deleted first. See cleanup-demo.mjs to remove it all.
import { createHmac, randomBytes } from "node:crypto";

import { devPool, q, loadDevEnv } from "./db.mjs";

export const DEMO = {
	// Slug único por execução: a página do evento é cacheada por URL
	// (Cache Components), então recriar o demo com o mesmo slug deixaria o
	// cache apontando para o id antigo.
	slug: `tutorial-certificados-${randomBytes(2).toString("hex")}`,
	eventName: "Jornada Universitária de Exemplo",
	ownerEmail: "org.tutorial@seed.verific.test",
	ownerName: "Organização da Jornada (fictícia)",
	userEmail: "mariana.tutorial@seed.verific.test",
	userName: "Mariana Alves de Souza",
	displayName: "Mariana A. de Souza",
	// Event ran 2026-12-07..2026-12-09 (America/Maceio, UTC-3): local midnight
	// is 03:00Z, matching how the seed stores check-in days.
	startDate: "2026-12-07T03:00:00.000Z",
	endDate: "2026-12-09T03:00:00.000Z",
	seedEventUrl: "seed-certificados",
};

const uuid = () => crypto.randomUUID();
const hex = (n) => randomBytes(n).toString("hex");
// The neon driver serializes JS arrays as Postgres array literals; jsonb
// columns need real JSON text.
const json = (v) => (v == null ? null : JSON.stringify(v));

async function cleanup(pool) {
	const demoProject = await q(
		pool,
		"select id from projects where url like 'tutorial-certificados%'",
	);
	const projectIds = demoProject.map((r) => r.id);
	const demoUsers = await q(
		pool,
		"select id from users where email like '%.tutorial@seed.verific.test'",
	);
	const userIds = demoUsers.map((r) => r.id);

	if (userIds.length) {
		await q(pool, "delete from sessions where user_id = any($1::uuid[])", [
			userIds,
		]);
		await q(pool, "delete from accounts where user_id = any($1::uuid[])", [
			userIds,
		]);
	}
	if (projectIds.length) {
		const p = projectIds;
		await q(
			pool,
			"delete from event_certificates where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			"delete from signature_requests where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			"delete from certificate_requests where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			`delete from session_attendances where participant_id in
			   (select id from participants where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			`delete from participant_checkins where participant_id in
			   (select id from participants where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			`delete from participant_activities where participant_id in
			   (select id from participants where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			`delete from form_answers where participant_id in
			   (select id from participants where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			"delete from participants where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			`delete from activity_sessions where activity_id in
			   (select id from activities where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			"delete from activities where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			"delete from form_fields where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			"delete from form_sections where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			"delete from form_versions where project_id = any($1::uuid[])",
			[p],
		);
		await q(
			pool,
			`delete from document_template_versions where template_id in
			   (select id from document_templates where project_id = any($1::uuid[]))`,
			[p],
		);
		await q(
			pool,
			"delete from document_templates where project_id = any($1::uuid[])",
			[p],
		);
		await q(pool, "delete from projects where id = any($1::uuid[])", [p]);
	}
	if (userIds.length) {
		await q(pool, "delete from users where id = any($1::uuid[])", [
			userIds,
		]);
	}
}

async function main() {
	const pool = devPool();
	await cleanup(pool);

	const seedProject = (
		await q(pool, "select * from projects where url = $1", [
			DEMO.seedEventUrl,
		])
	)[0];
	if (!seedProject) throw new Error("seed event not found");

	// --- users -------------------------------------------------------------
	const ownerId = uuid();
	const userId = uuid();
	await q(
		pool,
		`insert into users (id, name, email, "emailVerified", public_email, created_at, updated_at)
		 values ($1, $2, $3, true, $3, now(), now())`,
		[ownerId, DEMO.ownerName, DEMO.ownerEmail],
	);
	await q(
		pool,
		`insert into users (id, name, email, "emailVerified", public_email, created_at, updated_at)
		 values ($1, $2, $3, true, $3, now(), now())`,
		[userId, DEMO.userName, DEMO.userEmail],
	);

	// --- project (copy of the seed event, isolated id/slug, tuned settings) --
	const settings = JSON.parse(
		JSON.stringify(seedProject.certificate_settings ?? {}),
	);
	settings.version = 1;
	settings.issuance = { mode: "on_demand" };
	settings.signaturePolicy = { mode: "none" };
	settings.minimumWorkload = { enabled: false, minutes: 0, notify: true };
	settings.reception = {
		mode: "fixed",
		fixedMinutesPerDay: 60,
		periods: [],
		requiresActivity: true,
	};
	settings.holderScopes = { event: true, reception: true, activity: true };
	settings.overlapPolicy = "block";
	settings.perActivityParticipantAll = true;
	settings.speakerMode = "aggregate";
	settings.monitorMode = "aggregate";
	settings.nameEdit = { allowParticipantEdit: true };
	settings.confirmation = { editableFieldKeys: ["cpf", "matricula"] };
	settings.publicPage = { nameMode: "full", allowedFormFieldKeys: ["curso"] };
	settings.issuer = {
		institution:
			"Instituto de Computação da Universidade Federal de Alagoas",
		institutionArticle: "O",
		edition: "1ª",
		acronym: "IC",
		modality: "presencial",
	};
	settings.notifications = {
		sendAvailable: true,
		sendMinimumNotMet: true,
		sendReadyToIssue: true,
	};

	const projectId = uuid();
	await q(
		pool,
		`insert into projects (
			id, name, description, welcome_message, url, address,
			is_registration_enabled, is_archived, profiles_enabled,
			primary_color, secondary_color, theme,
			start_date, end_date, owner_id, created_at, certificate_settings
		) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14,$15,now(),$16::jsonb)`,
		[
			projectId,
			DEMO.eventName,
			"Evento fictício criado para a demonstração de emissão de certificados.",
			"Bem-vindo à Jornada Universitária de Exemplo!",
			DEMO.slug,
			"Universidade Federal de Alagoas — Campus A. C. Simões, Maceió/AL",
			false,
			true, // arquivado: libera a emissão (gate ligado em produção)
			false,
			seedProject.primary_color,
			seedProject.secondary_color,
			json(seedProject.theme),
			DEMO.startDate,
			DEMO.endDate,
			ownerId,
			JSON.stringify(settings),
		],
	);

	// --- form: copy the published form of the seed event ---------------------
	const seedVersions = await q(
		pool,
		`select * from form_versions where project_id = $1 and is_published = true order by version desc limit 1`,
		[seedProject.id],
	);
	const seedVersion = seedVersions[0];
	const versionId = uuid();
	await q(
		pool,
		`insert into form_versions (id, project_id, activity_id, version, is_published, created_by, created_at, published_at)
		 values ($1,$2,null,$3,true,$4,now(),now())`,
		[versionId, projectId, seedVersion.version + 100, ownerId],
	);
	const sectionMap = new Map();
	for (const s of await q(
		pool,
		"select * from form_sections where form_version_id = $1",
		[seedVersion.id],
	)) {
		const newId = uuid();
		sectionMap.set(s.id, newId);
		await q(
			pool,
			`insert into form_sections (id, form_version_id, project_id, title, "order", visibility_rule, created_at)
			 values ($1,$2,$3,$4,$5,$6::jsonb,now())`,
			[
				newId,
				versionId,
				projectId,
				s.title,
				s.order,
				json(s.visibility_rule),
			],
		);
	}
	const fieldMap = new Map();
	for (const f of await q(
		pool,
		`select * from form_fields where form_version_id = $1 order by "order"`,
		[seedVersion.id],
	)) {
		const newId = uuid();
		fieldMap.set(f.id, { id: newId, key: f.key });
		await q(
			pool,
			`insert into form_fields (id, form_version_id, project_id, key, label, type, help_text, required, "order", section_id, half_width, options, allow_other, validation, is_visible, editable_after_signup, is_active, created_at)
			 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12::jsonb,$13,$14::jsonb,$15,$16,$17,now())`,
			[
				newId,
				versionId,
				projectId,
				f.key,
				f.label,
				f.type,
				f.help_text,
				f.required,
				f.order,
				sectionMap.get(f.section_id) ?? null,
				f.half_width,
				json(f.options),
				f.allow_other,
				json(f.validation),
				f.is_visible,
				f.editable_after_signup,
				f.is_active,
			],
		);
	}

	// --- activities + sessions (2 atividades, no passado) -------------------
	const seedActivities = await q(
		pool,
		`select * from activities where project_id = $1 order by created_at limit 2`,
		[seedProject.id],
	);
	const activityIds = [];
	const sessions = [
		{ start: "2026-12-07T17:00:00.000Z", end: "2026-12-07T19:00:00.000Z" }, // 14h-16h local
		{ start: "2026-12-08T17:00:00.000Z", end: "2026-12-08T21:00:00.000Z" }, // 14h-18h local
	];
	for (const [i, a] of seedActivities.entries()) {
		const newId = uuid();
		activityIds.push(newId);
		await q(
			pool,
			`insert into activities (id, name, description, is_published, is_registration_open, audience, category, participants_limit, tolerance, workload, allow_overlap, waitlist_enabled, waitlist_offer_hours, waitlist_offer_minutes, address, project_id, created_at)
			 values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,now())`,
			[
				newId,
				a.name,
				a.description,
				true,
				false,
				a.audience,
				a.category,
				a.participants_limit,
				a.tolerance ?? 15,
				a.workload,
				a.allow_overlap,
				false,
				12,
				null,
				a.address,
				projectId,
			],
		);
		const s = sessions[i];
		await q(
			pool,
			`insert into activity_sessions (id, activity_id, starts_at, ends_at, address, created_at)
			 values ($1,$2,$3,$4,$5,now())`,
			[uuid(), newId, s.start, s.end, a.address],
		);
	}
	const sessionIds = (
		await q(
			pool,
			`select id, activity_id from activity_sessions where activity_id = any($1::uuid[]) order by starts_at`,
			[activityIds],
		)
	).map((r) => r.id);

	// --- certificate templates (layout copiado do evento seed) ---------------
	for (const t of await q(
		pool,
		"select * from document_templates where project_id = $1",
		[seedProject.id],
	)) {
		const newId = uuid();
		await q(
			pool,
			`insert into document_templates (id, project_id, kind, scope, name, layout, version, ready, created_by_user_id, created_at, updated_at)
			 values ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,now(),now())`,
			[
				newId,
				projectId,
				t.kind,
				t.scope,
				t.name,
				json(t.layout),
				t.version,
				t.ready,
				ownerId,
			],
		);
		for (const v of await q(
			pool,
			"select * from document_template_versions where template_id = $1",
			[t.id],
		)) {
			await q(
				pool,
				`insert into document_template_versions (template_id, version, layout, created_by_user_id, created_at)
				 select $1, version, layout::jsonb, $2, created_at from document_template_versions where template_id = $3 and version = $4`,
				[newId, ownerId, t.id, v.version],
			);
		}
	}

	// --- participant + vínculos ----------------------------------------------
	const participantId = uuid();
	await q(
		pool,
		`insert into participants (id, user_id, project_id, joined_at, short_id, ranking_opt_out, display_name)
		 values ($1,$2,$3,now(),$4,false,$5)`,
		[participantId, userId, projectId, hex(5), DEMO.displayName],
	);
	for (const a of activityIds) {
		await q(
			pool,
			`insert into participant_activities (participant_id, activity_id, role, "subscribedAt", overbooked, no_show)
			 values ($1,$2,'participant',now(),false,false)`,
			[participantId, a],
		);
	}
	for (const s of sessionIds) {
		await q(
			pool,
			`insert into session_attendances (session_id, participant_id, joined_at, left_at)
			 values ($1,$2,$3,$4)`,
			[s, participantId, DEMO.startDate, null],
		);
	}
	// check-ins nos dias 07 e 08/12 (meia-noite local = 03:00Z)
	for (const day of [
		"2026-12-07T03:00:00.000Z",
		"2026-12-08T03:00:00.000Z",
	]) {
		await q(
			pool,
			`insert into participant_checkins (id, project_id, participant_id, day, checked_in_at, checked_in_by_user_id, source)
			 values ($1,$2,$3,$4,$5,$6,'manual')`,
			[
				uuid(),
				projectId,
				participantId,
				day,
				day.replace("03:00", "11:30"),
				ownerId,
			],
		);
	}
	// respostas do formulário: cpf fica em branco de propósito (o diálogo de
	// conferência torna o campo preenchível — bom para a demonstração)
	for (const [oldFieldId, value] of [
		["matricula", "2026001234"],
		["curso", "Ciência da Computação"],
		["periodo", "3"],
	]) {
		const f = [...fieldMap.values()].find((x) => x.key === oldFieldId);
		if (!f) continue;
		await q(
			pool,
			`insert into form_answers (id, participant_id, field_id, form_version_id, project_id, value_text, answered_at, updated_at)
			 values ($1,$2,$3,$4,$5,$6,now(),now())`,
			[uuid(), participantId, f.id, versionId, projectId, value],
		);
	}

	// --- sessão de login (cookie assinado no formato do better-auth) ----------
	const token = randomBytes(24).toString("base64url");
	const sessionId = uuid();
	await q(
		pool,
		`insert into sessions (id, token, user_id, expires_at, ip_address, user_agent, created_at, updated_at)
		 values ($1,$2,$3,$4,$5,$6,now(),now())`,
		[
			sessionId,
			token,
			userId,
			new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString(),
			"127.0.0.1",
			"tutorial-demo",
		],
	);
	const secret = loadDevEnv().BETTER_AUTH_SECRET;
	const signed = sign(secret, token);
	const cookie = `better-auth.session_token=${signed}`;

	console.log(
		JSON.stringify(
			{
				projectId,
				userId,
				participantId,
				slug: DEMO.slug,
				email: DEMO.userEmail,
				sessionToken: token,
				cookie,
			},
			null,
			2,
		),
	);
	await pool.end();
}

// better-call's signCookieValue: `${value}.${base64(HMAC-SHA256(secret, value))}`,
// then encodeURIComponent over the whole thing.
function sign(secret, value) {
	if (!secret) throw new Error("BETTER_AUTH_SECRET not found");
	const sig = createHmac("sha256", secret).update(value).digest("base64");
	return encodeURIComponent(`${value}.${sig}`);
}

main().catch((e) => {
	console.error(e);
	process.exit(1);
});
