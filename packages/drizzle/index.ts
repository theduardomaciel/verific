import { Pool } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-serverless";

import { drizzle_env as env } from "@verific/env/drizzle_env";

import * as schema from "./schema";

/** Cria uma conexão independente, por exemplo para scripts que apontam para outro banco. */
export function createDatabase(connectionString: string) {
	const pool = new Pool({ connectionString });
	return {
		db: drizzle(pool, { schema }),
		close: () => pool.end(),
	};
}

export const db = createDatabase(env.DATABASE_URL).db;
