// Removes every row created by setup-demo.mjs (projects with a
// `tutorial-certificados*` slug and the fictional `*.tutorial@seed.verific.test`
// users), in child-first order so foreign keys stay satisfied.
//
// Usage: node cleanup-demo.mjs
import { pathToFileURL } from "node:url";

import { devPool, q } from "./db.mjs";

export async function cleanup(pool) {
	const projectIds = (
		await q(
			pool,
			"select id from projects where url like 'tutorial-certificados%'",
		)
	).map((r) => r.id);
	const userIds = (
		await q(
			pool,
			"select id from users where email like '%.tutorial@seed.verific.test'",
		)
	).map((r) => r.id);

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
		const inProjectParticipants = `(select id from participants where project_id = any($1::uuid[]))`;
		for (const sql of [
			"delete from event_certificates where project_id = any($1::uuid[])",
			"delete from signature_requests where project_id = any($1::uuid[])",
			"delete from certificate_requests where project_id = any($1::uuid[])",
			`delete from session_attendances where participant_id in ${inProjectParticipants}`,
			`delete from participant_checkins where participant_id in ${inProjectParticipants}`,
			`delete from participant_activities where participant_id in ${inProjectParticipants}`,
			`delete from form_answers where participant_id in ${inProjectParticipants}`,
			"delete from participants where project_id = any($1::uuid[])",
			`delete from activity_sessions where activity_id in
			   (select id from activities where project_id = any($1::uuid[]))`,
			"delete from activities where project_id = any($1::uuid[])",
			"delete from form_fields where project_id = any($1::uuid[])",
			"delete from form_sections where project_id = any($1::uuid[])",
			"delete from form_versions where project_id = any($1::uuid[])",
			`delete from document_template_versions where template_id in
			   (select id from document_templates where project_id = any($1::uuid[]))`,
			"delete from document_templates where project_id = any($1::uuid[])",
			"delete from projects where id = any($1::uuid[])",
		]) {
			await q(pool, sql, [p]);
		}
	}

	if (userIds.length) {
		await q(pool, "delete from users where id = any($1::uuid[])", [
			userIds,
		]);
	}

	return { projects: projectIds.length, users: userIds.length };
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	const pool = devPool();
	const removed = await cleanup(pool);
	console.log("removido:", removed);
	await pool.end();
}
