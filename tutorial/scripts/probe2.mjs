import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { devPool, q } from "./db.mjs";
const here = path.dirname(fileURLToPath(import.meta.url));
const session = JSON.parse(
	readFileSync(path.join(here, "..", "raw", "demo-session.json"), "utf8"),
);
const pool = devPool();
const p = (
	await q(
		pool,
		"select id, url, certificate_settings from projects where url=$1",
		[session.slug],
	)
)[0];
console.log("project:", p.url);
const cs = p.certificate_settings;
console.log(
	"settings:",
	JSON.stringify({
		issuance: cs.issuance,
		overlap: cs.overlapPolicy,
		perAll: cs.perActivityParticipantAll,
		holderScopes: cs.holderScopes,
		reception: cs.reception,
		min: cs.minimumWorkload,
		sig: cs.signaturePolicy,
	}),
);
console.log(
	"participants:",
	await q(
		pool,
		"select id, user_id, display_name from participants where project_id=$1",
		[p.id],
	),
);
console.log(
	"activities:",
	await q(
		pool,
		"select a.id, a.name, a.workload, (select count(*) from participant_activities pa where pa.activity_id=a.id) linked, (select count(*) from activity_sessions s join session_attendances sa on sa.session_id=s.id where s.activity_id=a.id) attended from activities a where a.project_id=$1",
		[p.id],
	),
);
console.log(
	"checkins:",
	await q(pool, "select day from participant_checkins where project_id=$1", [
		p.id,
	]),
);
// trpc call
const input = encodeURIComponent(
	JSON.stringify({ 0: { json: { projectId: p.id } } }),
);
const r = await fetch(
	`http://localhost:3000/api/trpc/getMyCertificateOffer?batch=1&input=${input}`,
	{ headers: { cookie: session.cookie } },
);
const j = await r.json();
console.log("trpc status:", r.status);
const data = j[0]?.result?.data?.json ?? j[0]?.error;
console.log(JSON.stringify(data, null, 1)?.slice(0, 2500));
await pool.end();
