import { formatBytes, formatExtension, formatMime, joinLabels } from "./rules";

function splitAccept(accept: string): string[] {
	return accept
		.split(",")
		.map((token) => token.trim().toLowerCase())
		.filter(Boolean);
}

export function fileMatchesAccept(file: File, accept: string): boolean {
	const tokens = splitAccept(accept);
	if (tokens.length === 0) return true;
	const name = file.name.toLowerCase();
	const type = (file.type || "").toLowerCase();
	return tokens.some((token) => {
		if (token.startsWith(".")) return name.endsWith(token);
		if (token.endsWith("/*")) return type.startsWith(token.slice(0, -1));
		return type === token;
	});
}

/** Texto amigável para a lista de tipos aceitos ("PNG, JPG ou PDF"). */
export function describeAccept(accept: string): string {
	const labels = splitAccept(accept).map((token) => {
		if (token.startsWith(".")) {
			return formatExtension(token) || token.slice(1).toUpperCase();
		}
		if (token.endsWith("/*")) {
			return token.slice(0, -2).toUpperCase();
		}
		return formatMime(token);
	});
	return joinLabels([...new Set(labels)]);
}

/** Valida um arquivo antes de qualquer trabalho de upload. */
export function validateFile(
	file: File,
	input: { accept: string; maxBytes?: number },
): string | null {
	if (file.size === 0 && !file.type) {
		return "Selecione um arquivo, não uma pasta.";
	}
	if (input.accept && !fileMatchesAccept(file, input.accept)) {
		return `Formato não aceito. Envie ${describeAccept(input.accept)}.`;
	}
	if (input.maxBytes && file.size > input.maxBytes) {
		return `Arquivo maior que ${formatBytes(input.maxBytes)}.`;
	}
	return null;
}
