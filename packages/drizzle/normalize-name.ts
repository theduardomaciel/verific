/**
 * Normalização de nomes exibidos (certificados, perfis, listas).
 *
 * Só corrige nomes escritos inteiramente em maiúsculas ou inteiramente em
 * minúsculas. Nomes já capitalizados de forma mista são preservados: a regra
 * existe para consertar "JOAO DA SILVA" / "joao da silva", não para adivinhar
 * a capitalização de "McDonald" ou "iPhone".
 *
 * Client-safe: nenhum import de banco, Node ou Next.
 */

const PARTICLES = new Set([
	"a",
	"as",
	"da",
	"das",
	"de",
	"do",
	"dos",
	"e",
	"o",
	"os",
]);

/** Números romanos usados como sufixo de nome (III, IV, XII…). */
const ROMAN_NUMERAL =
	/^M{0,4}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/i;

function collapseWhitespace(value: string): string {
	return value.replace(/\s+/g, " ").trim();
}

function lettersOf(value: string): string[] {
	return Array.from(value).filter((char) => /\p{L}/u.test(char));
}

/** `true` quando há ao menos uma letra e todas são maiúsculas. */
export function isAllUpper(value: string): boolean {
	const letters = lettersOf(value);
	return (
		letters.length > 0 &&
		letters.every((char) => char === char.toUpperCase())
	);
}

/** `true` quando há ao menos uma letra e todas são minúsculas. */
export function isAllLower(value: string): boolean {
	const letters = lettersOf(value);
	return (
		letters.length > 0 &&
		letters.every((char) => char === char.toLowerCase())
	);
}

function capitalize(value: string): string {
	const chars = Array.from(value);
	const first = chars.shift();
	if (!first) return value;
	return (
		first.toLocaleUpperCase("pt-BR") +
		chars.join("").toLocaleLowerCase("pt-BR")
	);
}

function isRomanNumeral(value: string): boolean {
	return value.length > 0 && value.length <= 8 && ROMAN_NUMERAL.test(value);
}

/** Capitaliza cada parte separada por apóstrofo: d'ávila → d'Ávila. */
function normalizeApostropheWord(word: string, lowerPrefix: boolean): string {
	const parts = word.split("'");
	return parts
		.map((part, index) => {
			if (!part) return part;
			// "d'Ávila", "D'Oliveira": a primeira parte é uma partícula de
			// uma letra; mantém minúscula quando o nome já começou.
			if (
				index === 0 &&
				lowerPrefix &&
				part.length === 1 &&
				/^[a-z]$/i.test(part)
			) {
				return part.toLocaleLowerCase("pt-BR");
			}
			return capitalize(part);
		})
		.join("'");
}

function normalizeWord(word: string, index: number, total: number): string {
	const lower = word.toLocaleLowerCase("pt-BR");
	if (isRomanNumeral(word)) return word.toLocaleUpperCase("pt-BR");
	if (PARTICLES.has(lower) && index > 0 && index < total - 1) return lower;
	if (word.includes("'")) return normalizeApostropheWord(word, index > 0);
	return capitalize(word);
}

function normalizeHyphenated(
	word: string,
	index: number,
	total: number,
): string {
	if (!word.includes("-")) {
		return normalizeWord(word, index, total);
	}
	const parts = word.split("-");
	return parts
		.map((part, partIndex) => {
			if (!part) return part;
			if (partIndex === 0) return normalizeWord(part, index, total);
			const lower = part.toLocaleLowerCase("pt-BR");
			const isInner = partIndex < parts.length - 1;
			if (isInner && PARTICLES.has(lower)) return lower;
			if (isRomanNumeral(part)) return part.toLocaleUpperCase("pt-BR");
			if (part.includes("'")) return normalizeApostropheWord(part, true);
			return capitalize(part);
		})
		.join("-");
}

/**
 * Devolve o nome com capitalização de título quando ele está inteiramente
 * em maiúsculas ou inteiramente em minúsculas. Caso contrário, devolve o
 * valor apenas com espaços normalizados.
 *
 * Exemplos:
 * - "JOAO DA SILVA" → "Joao da Silva"
 * - "maria d'ávila" → "Maria D'Ávila"
 * - "ANA PAULA DE SOUZA III" → "Ana Paula de Souza III"
 * - "João da Silva" → "João da Silva"
 */
export function normalizeDisplayName(value: string): string {
	const collapsed = collapseWhitespace(value);
	if (!collapsed) return collapsed;
	if (!isAllUpper(collapsed) && !isAllLower(collapsed)) return collapsed;

	const words = collapsed.split(" ");
	return words
		.map((word, index) => normalizeHyphenated(word, index, words.length))
		.join(" ");
}
