import {
	createHash,
	createHmac,
	hkdfSync,
	randomInt,
	timingSafeEqual,
} from "node:crypto";

import { env } from "@verific/env";

/**
 * Token do link de assinatura.
 *
 * **Determinístico, não sorteado.** O token é
 * `base64url(uuid do pedido) + "." + HMAC-SHA256(segredo, uuid:versão)`.
 *
 * A primeira versão deste módulo guardava só o sha256 de um token aleatório. O
 * problema apareceu ao ligar o e-mail: o serviço de notificações reconstrói as
 * props a partir do banco a cada tentativa (`buildProps`), então um token que
 * nunca é gravado não pode ser reenviado nem copiado do painel — e "reenviar
 * convite" é requisito. Derivar o token do id resolve sem guardar segredo: o
 * banco sozinho não gera link, o segredo sozinho não sabe qual pedido, e a
 * versão no HMAC é o que mata um link antigo no reenvio.
 *
 * O uuid viaja em claro dentro do token. Ele não é credencial: sozinho não
 * abre nada, porque a comparação do HMAC é que decide.
 */

/** HMAC truncado em 24 bytes (192 bits) — sobra para um segredo de link. */
const TAG_BYTES = 24;

let cachedSecret: Buffer | null = null;

/**
 * Segredo do HMAC.
 *
 * `SIGNATURE_TOKEN_SECRET` quando existe. Sem ela, deriva uma subchave de
 * `BETTER_AUTH_SECRET` com HKDF e um contexto fixo: reaproveitar o segredo
 * cru seria pior, e derivar mantém os dois usos independentes do ponto de
 * vista criptográfico. Girar o segredo de origem invalida os links vivos — é
 * o preço de não ter mais um segredo obrigatório para configurar.
 */
export function signatureTokenSecret(): Buffer {
	if (cachedSecret) return cachedSecret;
	// Em produção, o segredo tem de ser próprio. Cair para uma subchave do
	// segredo de autenticação faria girar `BETTER_AUTH_SECRET` derrubar todos os
	// links de assinatura vivos — um efeito colateral silencioso e difícil de
	// diagnosticar depois. Em dev/teste o fallback é conveniência.
	if (!env.SIGNATURE_TOKEN_SECRET && env.NODE_ENV === "production") {
		throw new Error(
			"[signatures] SIGNATURE_TOKEN_SECRET é obrigatório em produção: os links de assinatura não podem depender do segredo de autenticação.",
		);
	}
	const source = env.SIGNATURE_TOKEN_SECRET ?? env.BETTER_AUTH_SECRET;
	cachedSecret = Buffer.from(
		hkdfSync("sha256", source, "verific", "signature-request-token", 32),
	);
	return cachedSecret;
}

/** Só para os testes, que trocam o segredo entre casos. */
export function resetSignatureTokenSecretCache(): void {
	cachedSecret = null;
}

function uuidToBase64Url(uuid: string): string {
	const hex = uuid.replace(/-/g, "");
	return Buffer.from(hex, "hex").toString("base64url");
}

function base64UrlToUuid(encoded: string): string | null {
	try {
		const bytes = Buffer.from(encoded, "base64url");
		if (bytes.length !== 16) return null;
		const hex = bytes.toString("hex");
		return [
			hex.slice(0, 8),
			hex.slice(8, 12),
			hex.slice(12, 16),
			hex.slice(16, 20),
			hex.slice(20),
		].join("-");
	} catch {
		return null;
	}
}

function tokenTag(requestId: string, version: number): string {
	return createHmac("sha256", signatureTokenSecret())
		.update(`${requestId}:${version}`)
		.digest()
		.subarray(0, TAG_BYTES)
		.toString("base64url");
}

/**
 * Monta o token do link. `version` vem de `signature_requests.token_version`:
 * reenviar incrementa a coluna e o link anterior deixa de bater.
 */
export function buildSignatureToken(input: {
	requestId: string;
	version: number;
}): string {
	return `${uuidToBase64Url(input.requestId)}.${tokenTag(input.requestId, input.version)}`;
}

/** Separa o token sem validar o HMAC — a validação precisa da linha. */
export function parseSignatureToken(
	token: string,
): { requestId: string; tag: string } | null {
	const [encoded, tag] = token.split(".");
	if (!encoded || !tag) return null;
	const requestId = base64UrlToUuid(encoded);
	if (!requestId) return null;
	return { requestId, tag };
}

/**
 * Confere o HMAC em tempo constante. `false` também quando o status não é
 * vivo: um token criptograficamente válido de um pedido já assinado não pode
 * reabrir a página.
 */
export function isSignatureTokenValid(
	token: string,
	row: { id: string; tokenVersion: number },
): boolean {
	const parsed = parseSignatureToken(token);
	if (!parsed || parsed.requestId !== row.id) return false;
	const expected = Buffer.from(tokenTag(row.id, row.tokenVersion));
	const actual = Buffer.from(parsed.tag);
	if (expected.length !== actual.length) return false;
	return timingSafeEqual(expected, actual);
}

/**
 * Alternativa determinística ao hash de convite, usada no índice de evidências
 * para registrar *qual* link foi usado sem gravar o link.
 */
export function tokenFingerprint(token: string): string {
	return createHash("sha256").update(token).digest("hex").slice(0, 16);
}

/**
 * Alfabeto sem ambíguos para os códigos que alguém digita ou lê de um QR:
 * sem O/0, I/1, L. Mesma ideia de `certificates/codes.ts`.
 */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

/** Código curto de uso único para a passagem ao celular. */
export function generateShortCode(length = 8): string {
	let code = "";
	for (let index = 0; index < length; index++) {
		code += CODE_ALPHABET[randomIntBelow(CODE_ALPHABET.length)];
	}
	return code;
}

/** Código de verificação por e-mail: 6 dígitos, com zeros à esquerda. */
export function generateNumericCode(length = 6): string {
	let code = "";
	for (let index = 0; index < length; index++) {
		code += String(randomIntBelow(10));
	}
	return code;
}

function randomIntBelow(maxExclusive: number): number {
	// `/dev/urandom` via node:crypto; `%` sobre 32 bits é desprezível aqui,
	// mas usamos a API que já faz rejeição de módulo.
	return randomInt(0, maxExclusive);
}

/** Comparação de hex em tempo constante. */
export function safeEqualHex(a: string, b: string): boolean {
	if (a.length !== b.length) return false;
	try {
		return timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));
	} catch {
		return false;
	}
}

/**
 * Impressão digital do aparelho, para detectar reuso do link.
 *
 * Não é fingerprint de navegador: é IP + User-Agent, o que a sessão já expõe.
 * Serve para *avisar*, nunca para negar sozinho — rede móvel troca de IP no
 * meio de uma assinatura legítima.
 */
export function deviceFingerprint(input: {
	ip?: string | null;
	userAgent?: string | null;
}): string {
	return createHash("sha256")
		.update(`${input.ip ?? ""}|${input.userAgent ?? ""}`)
		.digest("hex");
}

/** E-mail sempre comparado e gravado em minúsculas. */
export function normalizeEmail(email: string): string {
	return email.trim().toLowerCase();
}

/** CPF só dígitos; `null` quando vazio. Não valida dígitos — isso é do zod. */
export function normalizeCpf(cpf: string | null | undefined): string | null {
	if (!cpf) return null;
	const digits = cpf.replace(/\D/g, "");
	return digits.length === 0 ? null : digits;
}

/**
 * Mascara o CPF para exibição, revelando só o fim: `123.456.789-01` →
 * `***.***.789-01`. É o que a página de confirmação mostra de volta para o
 * signatário conferir que o convite é dele, sem imprimir o documento inteiro
 * numa tela pública.
 */
export function maskCpf(cpf: string | null | undefined): string | null {
	if (!cpf) return null;
	const digits = cpf.replace(/\D/g, "");
	if (digits.length !== 11) return null;
	return `***.***.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/** Mascara o e-mail: `ana.souza@ufal.br` → `an***@ufal.br`. */
export function maskEmail(email: string): string {
	const [local, domain] = email.split("@");
	if (!domain) return "***";
	const head = local?.slice(0, 2) ?? "";
	return `${head}***@${domain}`;
}
