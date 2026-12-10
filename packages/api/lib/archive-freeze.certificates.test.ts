import { describe, expect, it, vi } from "vitest";

vi.mock("@verific/drizzle", () => ({
	db: { query: {}, insert: vi.fn(), update: vi.fn(), delete: vi.fn() },
}));
vi.mock("@verific/env", () => ({ env: {}, appUrl: "https://example.com" }));
vi.mock("../lib/storage", () => ({ storage: {} }));

import { certificatesRouter } from "../routers/certificates";
import { signaturesRouter } from "../routers/signatures";
import { isArchiveFreezeAllowed } from "./archive-freeze";

/**
 * O congelamento de evento arquivado recusa toda mutation fora da lista de
 * exceções. O módulo de certificados precisa inteiro ali: ele existe para
 * rodar **depois** do arquivamento, e o gate de emissão exige o evento
 * arquivado. Uma procedure nova esquecida na lista fica impossível de usar —
 * bloqueada pelo congelamento com o evento arquivado e pelo gate sem ele.
 */
function mutationPaths(router: {
	_def: { procedures: Record<string, { _def: { type: string } }> };
}): string[] {
	return Object.entries(router._def.procedures)
		.filter(([, procedure]) => procedure._def.type === "mutation")
		.map(([path]) => path)
		.sort();
}

describe("archive freeze e módulo de certificados", () => {
	it("libera todas as mutations de certificados", () => {
		const paths = mutationPaths(certificatesRouter as never);

		expect(paths.length).toBeGreaterThan(0);
		const blocked = paths.filter((path) => !isArchiveFreezeAllowed(path));
		expect(blocked).toEqual([]);
	});

	it("libera as mutations de assinatura", () => {
		const paths = mutationPaths(signaturesRouter as never);

		expect(paths.length).toBeGreaterThan(0);
		const blocked = paths.filter((path) => !isArchiveFreezeAllowed(path));
		expect(blocked).toEqual([]);
	});

	/**
	 * Mora em `routers/forms.ts`, junto das mutations de formulário que o
	 * arquivamento realmente precisa congelar — por isso a checagem é por
	 * nome, não pelo router inteiro.
	 */
	it("libera a confirmação de dados do titular", () => {
		expect(isArchiveFreezeAllowed("confirmMyCertificateData")).toBe(true);
	});
});
