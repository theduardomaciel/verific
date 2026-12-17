// Devolve o titular fictício ao estado que setup-demo.mjs deixou: nenhum
// documento emitido e o CPF em branco. Cada caminho de emissão (documento
// agregado, certificados separados) e cada gravação precisam desse estado,
// porque emitir um fecha o outro e a conferência de dados grava o CPF.
//
// Só toca no participante do evento criado pelo setup, no banco de
// desenvolvimento (ver db.mjs).
//
// Usage: node reset-demo.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { devPool, q } from "./db.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export async function resetHolder(session) {
	const pool = devPool();
	await q(
		pool,
		"delete from event_certificates where project_id = $1 and user_id = $2",
		[session.projectId, session.userId],
	);
	await q(
		pool,
		`delete from form_answers where participant_id = $1 and field_id in
		   (select id from form_fields where project_id = $2 and key = 'cpf')`,
		[session.participantId, session.projectId],
	);
	await pool.end();
}

export function demoSession() {
	return JSON.parse(
		readFileSync(path.join(ROOT, "raw", "demo-session.json"), "utf8"),
	);
}

if (
	process.argv[1] &&
	import.meta.url === pathToFileURL(process.argv[1]).href
) {
	await resetHolder(demoSession());
	console.log("titular do demo de volta ao estado inicial");
}
