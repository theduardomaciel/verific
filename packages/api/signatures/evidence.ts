import { createHash } from "node:crypto";

import { desc, eq, sql } from "@verific/drizzle/orm";
import { signatureEvidence, signatureRequest } from "@verific/drizzle/schema";

import type { Tx } from "../seats";

/**
 * Trilha de evidências do pedido de assinatura.
 *
 * Cada linha encadeia a anterior: `hash = sha256(canônico({seq, type, ip, ua,
 * payload, createdAt}) + prevHash)`. Alterar uma linha antiga quebra todas as
 * seguintes, e `verifyEvidenceChain` aponta o primeiro elo rompido.
 *
 * O que isto **é**: o dossiê da assinatura — quem abriu, quando, de onde, com
 * que código, e o que aceitou. O que isto **não é**: prova criptográfica. Quem
 * escreve no banco pode reescrever a cadeia inteira. A prova é o selo PAdES do
 * PDF, que exige a chave privada.
 */

/** `prevHash` da primeira linha da cadeia. */
export const ZERO_HASH = "0".repeat(64);

/**
 * JSON canônico: chaves ordenadas em todos os níveis, sem espaço, `Date` em
 * ISO. Sem isso, dois objetos iguais em conteúdo dariam hashes diferentes
 * conforme a ordem de inserção das chaves, e a verificação acusaria quebra
 * onde não houve.
 */
export function canonicalJson(value: unknown): string {
	return JSON.stringify(canonicalize(value));
}

function canonicalize(value: unknown): unknown {
	if (value === null || value === undefined) return null;
	if (value instanceof Date) return value.toISOString();
	if (Array.isArray(value)) return value.map(canonicalize);
	if (typeof value === "object") {
		const source = value as Record<string, unknown>;
		const out: Record<string, unknown> = {};
		for (const key of Object.keys(source).sort()) {
			// `undefined` some do objeto em vez de virar `null`: o hash de
			// `{a: 1}` e de `{a: 1, b: undefined}` tem que ser o mesmo, senão
			// gravar ou não gravar um campo opcional quebraria a cadeia.
			if (source[key] === undefined) continue;
			out[key] = canonicalize(source[key]);
		}
		return out;
	}
	return value;
}

/** Tipos de evento da trilha. Coluna `text`, sem enum no banco. */
export const SIGNATURE_EVIDENCE_TYPES = [
	"link_issued",
	"link_resent",
	"link_revoked",
	"link_viewed",
	"otp_requested",
	"otp_verified",
	"otp_failed",
	"fingerprint_changed",
	"consent_accepted",
	"signature_captured",
	"handoff_created",
	"handoff_claimed",
	"completed",
	"declined",
	"expired",
] as const;

export type SignatureEvidenceType = (typeof SIGNATURE_EVIDENCE_TYPES)[number];

export interface EvidenceContext {
	ip?: string | null;
	userAgent?: string | null;
}

export interface AppendEvidenceInput extends EvidenceContext {
	requestId: string;
	type: SignatureEvidenceType;
	payload?: Record<string, unknown>;
}

export interface EvidenceRow {
	id: string;
	seq: number;
	type: string;
	ip: string | null;
	userAgent: string | null;
	payload: Record<string, unknown>;
	prevHash: string;
	hash: string;
	createdAt: Date;
}

export function computeEvidenceHash(input: {
	seq: number;
	type: string;
	ip: string | null;
	userAgent: string | null;
	payload: Record<string, unknown>;
	prevHash: string;
	createdAt: Date;
}): string {
	return createHash("sha256")
		.update(
			canonicalJson({
				seq: input.seq,
				type: input.type,
				ip: input.ip,
				userAgent: input.userAgent,
				payload: input.payload,
				createdAt: input.createdAt,
			}) + input.prevHash,
		)
		.digest("hex");
}

/**
 * Anexa uma linha à trilha, dentro da transação da mudança de estado que ela
 * descreve.
 *
 * A linha do pedido é travada (`for update`) antes de ler o último `seq`: sem
 * a trava, dois cliques simultâneos leriam o mesmo `prevHash` e a cadeia
 * bifurcaria. O índice único `(request_id, seq)` é a rede de segurança.
 */
export async function appendEvidence(
	tx: Tx,
	input: AppendEvidenceInput,
): Promise<EvidenceRow> {
	const locked = await tx
		.select({ id: signatureRequest.id })
		.from(signatureRequest)
		.where(eq(signatureRequest.id, input.requestId))
		.for("update");
	if (locked.length === 0) {
		throw new Error(
			`[signatures] pedido ${input.requestId} não existe para anexar evidência.`,
		);
	}

	const [last] = await tx
		.select({
			seq: signatureEvidence.seq,
			hash: signatureEvidence.hash,
		})
		.from(signatureEvidence)
		.where(eq(signatureEvidence.requestId, input.requestId))
		.orderBy(desc(signatureEvidence.seq))
		.limit(1);

	const seq = (last?.seq ?? 0) + 1;
	const prevHash = last?.hash ?? ZERO_HASH;
	const ip = input.ip ?? null;
	const userAgent = input.userAgent ?? null;
	const payload = input.payload ?? {};
	const createdAt = new Date();
	const hash = computeEvidenceHash({
		seq,
		type: input.type,
		ip,
		userAgent,
		payload,
		prevHash,
		createdAt,
	});

	const [row] = await tx
		.insert(signatureEvidence)
		.values({
			requestId: input.requestId,
			seq,
			type: input.type,
			ip,
			userAgent,
			payload,
			prevHash,
			hash,
			createdAt,
		})
		.returning();

	if (!row) {
		throw new Error("[signatures] falha ao gravar evidência.");
	}
	return row as EvidenceRow;
}

export interface ChainVerification {
	ok: boolean;
	count: number;
	/** `seq` do primeiro elo rompido, ou `null` quando a cadeia fecha. */
	brokenAtSeq: number | null;
	/** Hash da última linha — o que o termo de assinaturas compromete. */
	head: string | null;
}

/**
 * Recalcula a cadeia inteira. Usado pela verificação pública e pelos testes:
 * a mesma função responde "o dossiê está íntegro?" e "a cadeia que eu gravei
 * continua batendo?".
 */
export function verifyEvidenceChain(
	rows: ReadonlyArray<{
		seq: number;
		type: string;
		ip: string | null;
		userAgent: string | null;
		payload: Record<string, unknown>;
		prevHash: string;
		hash: string;
		createdAt: Date;
	}>,
): ChainVerification {
	let expectedPrev = ZERO_HASH;
	let expectedSeq = 1;
	for (const row of rows) {
		const expectedHash = computeEvidenceHash({
			seq: row.seq,
			type: row.type,
			ip: row.ip,
			userAgent: row.userAgent,
			payload: row.payload,
			prevHash: row.prevHash,
			createdAt: row.createdAt,
		});
		if (
			row.seq !== expectedSeq ||
			row.prevHash !== expectedPrev ||
			row.hash !== expectedHash
		) {
			return {
				ok: false,
				count: rows.length,
				brokenAtSeq: row.seq,
				head: rows.at(-1)?.hash ?? null,
			};
		}
		expectedPrev = row.hash;
		expectedSeq += 1;
	}
	return {
		ok: true,
		count: rows.length,
		brokenAtSeq: null,
		head: rows.at(-1)?.hash ?? null,
	};
}

/** Atalho para o SQL cru da trava, quando o chamador já tem a transação. */
export async function lockSignatureRequest(tx: Tx, requestId: string) {
	await tx.execute(
		sql`select id from ${signatureRequest} where id = ${requestId} for update`,
	);
}
