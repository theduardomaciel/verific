import type { CertificateSettings } from "./certificate-settings";

/**
 * O que a verificação pública faz com cada campo do formulário.
 *
 * Três estados, porque "mostrar" escondia metade do problema: um campo sensível
 * precisa poder aparecer coberto — o titular confere o próprio documento, o
 * visitante não o leva embora. O organizador escolhe entre ocultar, mascarar e
 * mostrar inteiro, e **campo sensível nunca vai inteiro**: a trava vale aqui,
 * no modo efetivo, e não só no seletor da tela. O servidor é quem monta a
 * resposta pública com `publicFieldMode` e `maskPublicFieldValue`, então o
 * valor cru não sai do banco.
 *
 * Documento tem regra própria (as mesmas dos certificados e listas de
 * aprovados): no CPF sobram os dígitos centrais, no RG somem o começo e o
 * dígito verificador. O resto dos campos segue a regra genérica.
 */

export const PUBLIC_FIELD_MODES = ["hidden", "masked", "full"] as const;

export type PublicFieldMode = (typeof PUBLIC_FIELD_MODES)[number];

export const PUBLIC_FIELD_MODE_LABELS: Record<PublicFieldMode, string> = {
	hidden: "Não mostrar",
	masked: "Mascarado",
	full: "Completo",
};

/**
 * Rótulo ou chave que pedem censura na página pública.
 *
 * Casa com a chave (slug do rótulo) e com o rótulo do formulário. O e-mail e o
 * telefone estão aqui porque identificar o titular é o objetivo da página, não
 * entregar contato.
 */
const SENSITIVE_PATTERN =
	/cpf|cnpj|\brg\b|identidade|documento|passaporte|\bcnh\b|telefone|celular|whats ?app|\bfone\b|e-?mail|nascimento|\bnasc\b|endere[çc]o|\bcep\b|\bpis\b|\bnis\b|eleitor|\bsus\b/i;

const CPF_PATTERN = /cpf/i;

/**
 * Identidade e "documento" entram na regra do RG: é o documento que a maioria
 * dos formulários pede, e o valor ainda decide — 11 dígitos ali é CPF.
 */
const RG_PATTERN = /\brg\b|identidade|documento|registro geral/i;

const EMAIL_PATTERN = /e-?mail/i;

/** Campo do formulário que não pode ser publicado inteiro. */
export function isSensitivePublicField(field: {
	key: string;
	label?: string | null;
}): boolean {
	return matchesField(SENSITIVE_PATTERN, field);
}

/** Regra de mascaramento que o campo pede. */
export type PublicFieldMask = "cpf" | "rg" | "email" | "generic";

export function publicFieldMask(field: {
	key: string;
	label?: string | null;
}): PublicFieldMask {
	if (matchesField(CPF_PATTERN, field)) return "cpf";
	if (matchesField(RG_PATTERN, field)) return "rg";
	if (matchesField(EMAIL_PATTERN, field)) return "email";
	return "generic";
}

function matchesField(
	pattern: RegExp,
	field: { key: string; label?: string | null },
): boolean {
	return (
		pattern.test(field.key) ||
		(field.label ? pattern.test(field.label) : false)
	);
}

/**
 * Modo efetivo de um campo na verificação pública.
 *
 * `sensitive` vem do chamador (`isSensitivePublicField`) porque a resposta
 * depende do rótulo e da chave do campo, que não moram nas configurações.
 */
export function publicFieldMode(
	publicPage: CertificateSettings["publicPage"],
	key: string,
	options: { sensitive: boolean },
): PublicFieldMode {
	if (!publicPage.allowedFormFieldKeys.includes(key)) return "hidden";
	if (options.sensitive) return "masked";
	return publicPage.maskedFormFieldKeys.includes(key) ? "masked" : "full";
}

/** Aplica um modo às duas listas, mantendo-as sem repetição e sem sobra. */
export function setPublicFieldMode(
	publicPage: CertificateSettings["publicPage"],
	key: string,
	mode: PublicFieldMode,
): CertificateSettings["publicPage"] {
	const allowedFormFieldKeys = publicPage.allowedFormFieldKeys.filter(
		(item) => item !== key,
	);
	const maskedFormFieldKeys = publicPage.maskedFormFieldKeys.filter(
		(item) => item !== key,
	);
	if (mode === "hidden") {
		return { ...publicPage, allowedFormFieldKeys, maskedFormFieldKeys };
	}
	return {
		...publicPage,
		allowedFormFieldKeys: [...allowedFormFieldKeys, key],
		maskedFormFieldKeys:
			mode === "masked"
				? [...maskedFormFieldKeys, key]
				: maskedFormFieldKeys,
	};
}

function digitsOf(value: string): string {
	return value.replace(/\D/g, "");
}

/**
 * CPF: só os dígitos centrais — `***.456.789-**`.
 *
 * Some o primeiro bloco e os dois dígitos verificadores. Quem tem o número
 * reconhece o próprio (o miolo é o que a pessoa memoriza junto do nome); quem
 * não tem não consegue nem começar a procurar, porque a busca começa pelo
 * começo do número.
 */
function maskCpf(digits: string): string {
	return `***.${digits.slice(3, 6)}.${digits.slice(6, 9)}-**`;
}

/**
 * RG: some o começo (dois números) e o dígito verificador — `**.345.678-*`.
 *
 * O RG não tem formato único no país; o que vale é que o trecho do meio, o que
 * a pessoa usa para se reconhecer, fica visível. O último dígito conta como
 * verificador em qualquer tamanho: cobrir um dígito a mais é melhor que deixar
 * o verificador de pé. O órgão emissor que vier antes dos números (`SSP-SP`,
 * `MG`) não é dado pessoal e continua impresso.
 */
function maskRg(value: string, digits: string): string {
	const middle = digits.slice(2, -1);
	const groups = middle.match(/.{1,3}/g) ?? [];
	if (groups.length === 0) return "";

	const firstDigit = value.search(/\d/);
	const prefix = firstDigit > 0 ? value.slice(0, firstDigit).trim() : "";
	const head = prefix ? (/[-/\s]$/.test(prefix) ? prefix : `${prefix}-`) : "";
	return `${head}**.${groups.join(".")}-*`;
}

/**
 * Valor coberto para a página pública.
 *
 * Sem o campo, vale a regra genérica: as duas últimas letras ou dígitos ficam
 * de pé e a pontuação é preservada, que é o que deixa o valor reconhecível sem
 * publicá-lo. Valor curto demais para sobrar algo é coberto por inteiro.
 */
export function maskPublicFieldValue(
	value: string,
	field?: { key: string; label?: string | null },
): string {
	const mask = field ? publicFieldMask(field) : "generic";
	if (mask === "cpf") {
		const digits = digitsOf(value);
		// Onze dígitos é a forma do CPF; fora dela, a regra genérica cobre mais.
		if (digits.length === 11) return maskCpf(digits);
	}
	if (mask === "rg") {
		const digits = digitsOf(value);
		if (digits.length === 11) return maskCpf(digits);
		if (digits.length >= 8) {
			const masked = maskRg(value, digits);
			if (masked) return masked;
		}
	}
	if (mask === "email") {
		const masked = maskEmail(value);
		if (masked) return masked;
	}
	return maskGenericValue(value);
}

/**
 * E-mail: some o endereço e fica o domínio — `***@example.com`.
 *
 * É a parte que não identifica ninguém, e a que o titular usa para confirmar
 * que o cadastro é o dele.
 */
function maskEmail(value: string): string | null {
	const at = value.lastIndexOf("@");
	if (at <= 0) return null;
	const domain = value.slice(at + 1).trim();
	if (domain.length === 0) return null;
	return `***@${domain}`;
}

function maskGenericValue(value: string): string {
	const characters = Array.from(value.trim());
	if (characters.length === 0) return "";
	const letters = characters.filter(isAlphanumeric).length;
	if (letters <= 3) return "*".repeat(Math.max(3, characters.length));

	const visible = new Set<number>();
	let kept = 0;
	for (let index = characters.length - 1; index >= 0 && kept < 2; index--) {
		if (isAlphanumeric(characters[index] ?? "")) {
			visible.add(index);
			kept += 1;
		}
	}
	return characters
		.map((character, index) =>
			visible.has(index) || !isAlphanumeric(character) ? character : "*",
		)
		.join("");
}

function isAlphanumeric(character: string): boolean {
	return /[\p{L}\p{N}]/u.test(character);
}
