import { describe, expect, it } from "vitest";

import { sortCertificateCandidates } from "./candidates-sort";

const candidates = [
	{ holderName: "Bruno", workloadMinutes: 120 },
	{ holderName: "Ana", workloadMinutes: 60 },
	{ holderName: "Carla", workloadMinutes: 60 },
];

describe("sortCertificateCandidates", () => {
	it("ordena por nome por padrão", () => {
		expect(
			sortCertificateCandidates(candidates, "name_asc").map(
				(candidate) => candidate.holderName,
			),
		).toEqual(["Ana", "Bruno", "Carla"]);
	});

	it("ordena pela carga acumulada, do maior para o menor", () => {
		expect(
			sortCertificateCandidates(candidates, "workload_desc").map(
				(candidate) => candidate.holderName,
			),
		).toEqual(["Bruno", "Ana", "Carla"]);
	});

	it("ordena pela carga acumulada, do menor para o maior", () => {
		expect(
			sortCertificateCandidates(candidates, "workload_asc").map(
				(candidate) => candidate.holderName,
			),
		).toEqual(["Ana", "Carla", "Bruno"]);
	});

	it("não altera a lista original", () => {
		sortCertificateCandidates(candidates, "workload_desc");

		expect(candidates.map((candidate) => candidate.holderName)).toEqual([
			"Bruno",
			"Ana",
			"Carla",
		]);
	});
});
