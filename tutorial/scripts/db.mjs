import { readFileSync } from "node:fs";
// Shared DB access for tutorial scripts: resolves @neondatabase/serverless from
// packages/drizzle and reads the DEV database URL only (never production).
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const requireDrizzle = createRequire(
	path.join(repoRoot, "packages/drizzle/package.json"),
);

function parseEnvFile(envPath) {
	const env = {};
	for (const line of readFileSync(envPath, "utf8").split(/\r?\n/)) {
		const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
		if (m) env[m[1]] = m[2];
	}
	return env;
}

export function loadDevEnv() {
	// packages/drizzle/.env holds the database URLs; apps/web/.env holds the
	// app secrets (BETTER_AUTH_SECRET). Dev only — production vars are never read.
	return {
		...parseEnvFile(path.join(repoRoot, "packages/drizzle/.env")),
		...parseEnvFile(path.join(repoRoot, "apps/web/.env")),
	};
}

export function devPool() {
	const env = loadDevEnv();
	const url = env.DATABASE_URL;
	if (!url) throw new Error("DATABASE_URL missing in packages/drizzle/.env");
	if (env.PRODUCTION_DATABASE_URL && url === env.PRODUCTION_DATABASE_URL) {
		throw new Error("Refusing to use PRODUCTION_DATABASE_URL");
	}
	const { Pool } = requireDrizzle("@neondatabase/serverless");
	return new Pool({ connectionString: url });
}

export async function q(pool, sql, params = []) {
	const r = await pool.query(sql, params);
	return r.rows;
}
