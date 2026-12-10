export const certificateCandidateSortOptions = [
	"name_asc",
	"workload_desc",
	"workload_asc",
] as const;

export type CertificateCandidateSort =
	(typeof certificateCandidateSortOptions)[number];

/**
 * Mantém a lista estável: em caso de empate na carga, desempata pelo nome.
 */
export function sortCertificateCandidates<
	T extends { holderName: string; workloadMinutes: number },
>(candidates: readonly T[], sort: CertificateCandidateSort): T[] {
	const byName = (a: T, b: T) =>
		a.holderName.localeCompare(b.holderName, "pt-BR");

	return [...candidates].sort((a, b) => {
		if (sort === "name_asc") return byName(a, b);
		const workloadDifference = a.workloadMinutes - b.workloadMinutes;
		if (workloadDifference !== 0) {
			return sort === "workload_asc"
				? workloadDifference
				: -workloadDifference;
		}
		return byName(a, b);
	});
}
