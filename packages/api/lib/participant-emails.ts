/**
 * Lista de e-mails dos inscritos, para disparo manual (Gmail, mala direta).
 *
 * O organizador exporta o CSV, confere com a tela de participantes e cola a
 * lista no Cco do e-mail. Duas coisas dão errado em silêncio nesse caminho, e é
 * contra elas que este módulo existe:
 *
 * - **vírgula no nome** — quem tem "Silva, João" desloca as colunas da planilha;
 * - **e-mail repetido** — a mesma pessoa recebe o aviso duas vezes, ou o CSV
 *   fica com uma linha a mais que ninguém confere.
 *
 * Duplicata e e-mail inválido são contados e saem no resumo do script: quem
 * exporta precisa saber que 310 inscritos viraram 309 endereços.
 */

export interface ParticipantContact {
	name: string;
	email: string;
	joinedAt: Date | null;
}

export interface ParticipantEmailList {
	/** CSV com cabeçalho (`nome,email,inscrito_em`), ordenado por nome. */
	csv: string;
	/** Endereços únicos, na mesma ordem do CSV: é o que vai no Cco. */
	emails: string[];
	/** Linhas exportadas. */
	total: number;
	/** Linhas sem e-mail válido. */
	invalid: number;
	/** Linhas repetidas (mesmo e-mail, já exportado). */
	duplicates: number;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Célula de CSV: entre aspas quando precisa, e nunca começando por `=`, `+`, `-`
 * ou `@` — planilha lê isso como fórmula, e um nome não é fórmula.
 */
export function csvCell(value: string): string {
	const safe = /^[=+\-@]/.test(value) ? `'${value}` : value;
	return /[",;\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildParticipantEmailList(
	contacts: readonly ParticipantContact[],
): ParticipantEmailList {
	const seen = new Set<string>();
	const rows: ParticipantContact[] = [];
	let invalid = 0;
	let duplicates = 0;

	for (const contact of contacts) {
		const email = contact.email.trim().toLowerCase();
		if (!EMAIL_PATTERN.test(email)) {
			invalid += 1;
			continue;
		}
		if (seen.has(email)) {
			duplicates += 1;
			continue;
		}
		seen.add(email);
		rows.push({ ...contact, email });
	}

	rows.sort((a, b) => a.name.localeCompare(b.name, "pt-BR"));

	const lines = [
		"nome,email,inscrito_em",
		...rows.map((row) =>
			[
				csvCell(row.name),
				csvCell(row.email),
				row.joinedAt ? csvCell(row.joinedAt.toISOString()) : "",
			].join(","),
		),
	];

	return {
		csv: `${lines.join("\n")}\n`,
		emails: rows.map((row) => row.email),
		total: rows.length,
		invalid,
		duplicates,
	};
}
