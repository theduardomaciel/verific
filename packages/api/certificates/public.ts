import {
	isSensitivePublicField,
	maskPublicFieldValue,
	publicFieldMode,
} from "@verific/drizzle/certificate-public-fields";
import type { CertificateSettings } from "@verific/drizzle/certificate-settings";

/** Mascara o nome para a página pública sem esconder o primeiro nome. */
const PARTICLES = new Set(["da", "das", "de", "do", "dos", "e"]);

export function maskCertificateName(name: string): string {
	const parts = name.trim().split(/\s+/).filter(Boolean);
	if (parts.length === 0) return "";
	if (parts.length === 1) return parts[0]!;
	const first = parts[0]!;
	const lastInitial = parts[parts.length - 1]?.[0]?.toUpperCase() ?? "";
	const middleInitials = parts
		.slice(1, -1)
		.filter((part) => !PARTICLES.has(part.toLocaleLowerCase("pt-BR")))
		.map((part) => part[0]?.toUpperCase() ?? "")
		.filter(Boolean)
		.map((initial) => `${initial}.`)
		.join(" ");
	return [first, middleInitials, lastInitial ? `${lastInitial}.` : ""]
		.filter(Boolean)
		.join(" ");
}

/**
 * Campos do formulário que a verificação pública devolve.
 *
 * Tudo o que a página mostra vem do snapshot, e o valor cru de um campo oculto
 * ou mascarado não sai daqui: o filtro e o mascaramento acontecem antes de
 * montar a resposta, e não na tela. Campo sensível (CPF, RG, telefone…) nunca
 * vai inteiro, mesmo que a organização tenha marcado "Completo".
 */
export function publicFormFields(
	formFields: Record<string, { label: string; value: string }>,
	publicPage: CertificateSettings["publicPage"],
): Record<string, { label: string; value: string }> {
	return Object.fromEntries(
		Object.entries(formFields).flatMap(([key, field]) => {
			const mode = publicFieldMode(publicPage, key, {
				sensitive: isSensitivePublicField({ key, label: field.label }),
			});
			if (mode === "hidden") return [];
			return [
				[
					key,
					{
						...field,
						value:
							mode === "masked"
								? maskPublicFieldValue(field.value, {
										key,
										label: field.label,
									})
								: field.value,
					},
				],
			];
		}),
	);
}
