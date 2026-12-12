import { describe, expect, it } from "vitest";

import {
	canonicalJson,
	computeEvidenceHash,
	verifyEvidenceChain,
	ZERO_HASH,
} from "./evidence";

const AT = new Date("2026-04-12T13:00:00.000Z");

function row(seq: number, prevHash: string, payload = {}) {
	const createdAt = new Date(AT.getTime() + seq * 1000);
	const base = {
		seq,
		type: "link_viewed",
		ip: "203.0.113.9",
		userAgent: "Mozilla/5.0",
		payload,
		prevHash,
		createdAt,
	};
	return { ...base, hash: computeEvidenceHash(base) };
}

describe("JSON canônico", () => {
	it("não depende da ordem das chaves", () => {
		expect(canonicalJson({ b: 1, a: 2 })).toBe(
			canonicalJson({ a: 2, b: 1 }),
		);
	});

	it("ordena em profundidade", () => {
		expect(canonicalJson({ x: { d: 1, c: 2 } })).toBe(
			'{"x":{"c":2,"d":1}}',
		);
	});

	it("normaliza Date em ISO", () => {
		expect(canonicalJson({ at: AT })).toBe(
			'{"at":"2026-04-12T13:00:00.000Z"}',
		);
	});

	it("descarta undefined para o hash não depender da chave presente", () => {
		expect(canonicalJson({ a: 1, b: undefined })).toBe(
			canonicalJson({ a: 1 }),
		);
	});
});

describe("cadeia de evidências", () => {
	it("aceita uma cadeia íntegra e devolve a cabeça", () => {
		const first = row(1, ZERO_HASH);
		const second = row(2, first.hash);
		const third = row(3, second.hash);
		const result = verifyEvidenceChain([first, second, third]);
		expect(result.ok).toBe(true);
		expect(result.count).toBe(3);
		expect(result.brokenAtSeq).toBeNull();
		expect(result.head).toBe(third.hash);
	});

	it("aceita cadeia vazia", () => {
		expect(verifyEvidenceChain([])).toEqual({
			ok: true,
			count: 0,
			brokenAtSeq: null,
			head: null,
		});
	});

	it("detecta alteração no payload de uma linha", () => {
		const first = row(1, ZERO_HASH, { token: "abc" });
		const second = row(2, first.hash);
		const tampered = {
			...first,
			payload: { token: "adulterado" },
		};
		const result = verifyEvidenceChain([tampered, second]);
		expect(result.ok).toBe(false);
		expect(result.brokenAtSeq).toBe(1);
	});

	it("detecta remoção de uma linha do meio", () => {
		const first = row(1, ZERO_HASH);
		const second = row(2, first.hash);
		const third = row(3, second.hash);
		const result = verifyEvidenceChain([first, third]);
		expect(result.ok).toBe(false);
		expect(result.brokenAtSeq).toBe(3);
	});

	it("detecta troca de ordem", () => {
		const first = row(1, ZERO_HASH);
		const second = row(2, first.hash);
		expect(verifyEvidenceChain([second, first]).ok).toBe(false);
	});

	it("detecta IP reescrito", () => {
		const first = row(1, ZERO_HASH);
		expect(verifyEvidenceChain([{ ...first, ip: "198.51.100.1" }]).ok).toBe(
			false,
		);
	});
});
