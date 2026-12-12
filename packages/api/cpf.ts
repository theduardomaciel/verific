/**
 * CPF: guardado como 11 dígitos (`"12345678900"`), exibido mascarado
 * (`"123.456.789-00"`). Fonte única do formato e da conferência dos dígitos
 * verificadores — o servidor valida com as mesmas regras que a tela usa para
 * mascarar. Módulo puro e client-safe: não importa banco.
 */

/** Só os dígitos, no máximo 11 (colar um CPF já formatado funciona). */
export function cpfDigits(value: string): string {
	return value.replace(/\D/g, "").slice(0, 11);
}

/** Máscara de exibição, parcial enquanto se digita. */
export function formatCpf(value: string): string {
	const digits = cpfDigits(value);
	if (digits.length <= 3) return digits;
	if (digits.length <= 6) return `${digits.slice(0, 3)}.${digits.slice(3)}`;
	if (digits.length <= 9) {
		return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6)}`;
	}
	return `${digits.slice(0, 3)}.${digits.slice(3, 6)}.${digits.slice(6, 9)}-${digits.slice(9)}`;
}

/**
 * Confere os dois dígitos verificadores. As sequências repetidas
 * (`"111.111.111-11"`) passam na conta mas não são CPFs válidos, então são
 * recusadas à parte.
 */
export function isValidCpf(value: string): boolean {
	const digits = cpfDigits(value);
	if (digits.length !== 11) return false;
	if (/^(\d)\1{10}$/.test(digits)) return false;

	const checkDigit = (length: number) => {
		let sum = 0;
		for (let i = 0; i < length; i++) {
			sum += Number(digits[i]) * (length + 1 - i);
		}
		const rest = (sum * 10) % 11;
		return rest === 10 ? 0 : rest;
	};

	return (
		checkDigit(9) === Number(digits[9]) &&
		checkDigit(10) === Number(digits[10])
	);
}
