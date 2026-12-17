import { devPool, q } from "./db.mjs";
const pool = devPool();
const proj = (
	await q(pool, "select id from projects where url='seed-certificados'")
)[0];
console.log(
	"signature_requests:",
	await q(
		pool,
		"select id, status from signature_requests where project_id=$1",
		[proj.id],
	),
);
console.log(
	"templates:",
	await q(
		pool,
		"select id, kind, scope, ready, name, length(layout::text) as layout_len from document_templates where project_id=$1",
		[proj.id],
	),
);
console.log(
	"dt cols:",
	(
		await q(
			pool,
			"select column_name from information_schema.columns where table_name='document_templates' order by ordinal_position",
		)
	)
		.map((c) => c.column_name)
		.join(", "),
);
console.log(
	"ec cols:",
	(
		await q(
			pool,
			"select column_name from information_schema.columns where table_name='event_certificates' order by ordinal_position",
		)
	)
		.map((c) => c.column_name)
		.join(", "),
);
await pool.end();
