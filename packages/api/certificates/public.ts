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
