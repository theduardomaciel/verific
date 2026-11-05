import { randomInt } from "node:crypto";

/**
 * Código de verificação: 12 caracteres de um alfabeto sem ambíguos
 * (sem O/0/I/1). Nunca sequencial; gerado com CSPRNG.
 */
export const CERTIFICATE_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CERTIFICATE_CODE_LENGTH = 12;

const CODE_RE = new RegExp(
	`^[${CERTIFICATE_CODE_ALPHABET}]{${CERTIFICATE_CODE_LENGTH}}$`,
);

export function generateCertificateCode(
	length = CERTIFICATE_CODE_LENGTH,
): string {
	let code = "";
	for (let index = 0; index < length; index++) {
		code +=
			CERTIFICATE_CODE_ALPHABET[
				randomInt(0, CERTIFICATE_CODE_ALPHABET.length)
			];
	}
	return code;
}

/** Aceita minúsculas/espaços/hífens e devolve o código canônico ou null. */
export function normalizeCertificateCode(raw: string): string | null {
	const normalized = raw
		.toUpperCase()
		.replace(/[^A-Z0-9]/g, "")
		.trim();
	return CODE_RE.test(normalized) ? normalized : null;
}

/** Exibição em grupos de 4: ABCD-EFGH-JKLM. */
export function groupCertificateCode(code: string): string {
	const normalized = normalizeCertificateCode(code) ?? code;
	return normalized.match(/.{1,4}/g)?.join("-") ?? normalized;
}
