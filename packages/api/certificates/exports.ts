import { TRPCError } from "@trpc/server";
import * as archiverModule from "archiver";

import { db } from "@verific/drizzle";
import { and, eq, inArray, isNull } from "@verific/drizzle/orm";
import {
	certificateExport,
	certificateExportItem,
	eventCertificate,
	project,
} from "@verific/drizzle/schema";
import { env } from "@verific/env";

import { storage } from "../lib/storage";
import { getCertificateJobScheduler } from "../scheduler";
import { buildWorkloadBreakdown } from "./breakdown";
import { getCertificatePdf } from "./certificate-pdf";
import { formatWorkloadMinutes } from "./format";

import type { Archiver } from "archiver";

const archiver = archiverModule as unknown as (
	format: "zip",
	options?: { zlib?: { level?: number } },
) => Archiver;

export interface CertificateExportFilter {
	kind?: "participant" | "monitor" | "speaker";
	scope?: "event" | "activity" | "reception";
	activityId?: string;
	search?: string;
}

async function refreshExportStatus(exportId: string) {
	const [row] = await db
		.select({
			total: certificateExport.total,
		})
		.from(certificateExport)
		.where(eq(certificateExport.id, exportId));
	if (!row) return;

	const items = await db
		.select({ status: certificateExportItem.status })
		.from(certificateExportItem)
		.where(eq(certificateExportItem.exportId, exportId));
	const completed = items.filter((item) => item.status === "done").length;
	const failed = items.filter((item) => item.status === "failed").length;
	const pending = items.filter((item) => item.status === "pending").length;
	await db
		.update(certificateExport)
		.set({ completed, failed })
		.where(eq(certificateExport.id, exportId));

	if (pending === 0 && completed + failed >= items.length) {
		const scheduler = await getCertificateJobScheduler();
		await scheduler.scheduleCertificateBundle({ exportId });
	}
}

export async function startCertificateExport(input: {
	projectId: string;
	actorUserId: string;
	filter: CertificateExportFilter;
}) {
	const conditions = [
		eq(eventCertificate.projectId, input.projectId),
		isNull(eventCertificate.revokedAt),
		input.filter.kind
			? eq(eventCertificate.kind, input.filter.kind)
			: undefined,
		input.filter.scope
			? eq(eventCertificate.scope, input.filter.scope)
			: undefined,
		input.filter.activityId
			? eq(eventCertificate.activityId, input.filter.activityId)
			: undefined,
	];
	const rows = await db
		.select({ id: eventCertificate.id })
		.from(eventCertificate)
		.where(and(...conditions));
	if (rows.length === 0) {
		throw new TRPCError({
			code: "BAD_REQUEST",
			message: "Nenhum certificado ativo para exportar.",
		});
	}

	const [created] = await db
		.insert(certificateExport)
		.values({
			projectId: input.projectId,
			createdByUserId: input.actorUserId,
			status: "queued",
			filter: input.filter as Record<string, unknown>,
			total: rows.length,
		})
		.returning({ id: certificateExport.id });
	if (!created) throw new Error("Não foi possível criar a exportação.");

	await db.insert(certificateExportItem).values(
		rows.map((row) => ({
			exportId: created.id,
			certificateId: row.id,
		})),
	);

	const scheduler = await getCertificateJobScheduler();
	if (!env.QSTASH_TOKEN) {
		// Sem QStash (dev/local), processa inline para a exportação não ficar
		// presa em "queued".
		for (const row of rows) {
			await processCertificateExportItem({
				exportId: created.id,
				certificateId: row.id,
			});
		}
		await bundleCertificateExport(created.id);
		return { exportId: created.id, total: rows.length };
	}
	await Promise.all(
		rows.map((row) =>
			scheduler.scheduleCertificateRender({
				exportId: created.id,
				certificateId: row.id,
			}),
		),
	);

	return { exportId: created.id, total: rows.length };
}

export async function processCertificateExportItem(input: {
	exportId: string;
	certificateId: string;
}) {
	const exportRow = await db.query.certificateExport.findFirst({
		where: eq(certificateExport.id, input.exportId),
	});
	if (!exportRow) return { status: "no-op" as const };
	if (exportRow.status === "ready" || exportRow.status === "failed") {
		return { status: "no-op" as const };
	}
	const item = await db.query.certificateExportItem.findFirst({
		where: and(
			eq(certificateExportItem.exportId, input.exportId),
			eq(certificateExportItem.certificateId, input.certificateId),
		),
	});
	if (!item || item.status === "done") return { status: "no-op" as const };

	try {
		if (!exportRow.createdByUserId) {
			throw new Error("Exportação sem usuário criador.");
		}
		await getCertificatePdf({
			certificateId: input.certificateId,
			userId: exportRow.createdByUserId,
		});
		await db
			.update(certificateExportItem)
			.set({ status: "done", error: null })
			.where(
				and(
					eq(certificateExportItem.exportId, input.exportId),
					eq(
						certificateExportItem.certificateId,
						input.certificateId,
					),
				),
			);
		await db
			.update(certificateExport)
			.set({ status: "rendering" })
			.where(eq(certificateExport.id, input.exportId));
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await db
			.update(certificateExportItem)
			.set({ status: "failed", error: message.slice(0, 500) })
			.where(
				and(
					eq(certificateExportItem.exportId, input.exportId),
					eq(
						certificateExportItem.certificateId,
						input.certificateId,
					),
				),
			);
	}

	await refreshExportStatus(input.exportId);
	return { status: "processed" as const };
}

export async function bundleCertificateExport(exportId: string) {
	const exportRow = await db.query.certificateExport.findFirst({
		where: eq(certificateExport.id, exportId),
	});
	if (!exportRow) return { status: "no-op" as const };
	if (exportRow.zipKey) return { status: "ready" as const };

	const items = await db
		.select({ certificateId: certificateExportItem.certificateId })
		.from(certificateExportItem)
		.where(
			and(
				eq(certificateExportItem.exportId, exportId),
				eq(certificateExportItem.status, "done"),
			),
		);
	if (items.length === 0) {
		await db
			.update(certificateExport)
			.set({ status: "failed", error: "Nenhum PDF foi gerado." })
			.where(eq(certificateExport.id, exportId));
		return { status: "failed" as const };
	}

	const certificates = await db.query.eventCertificate.findMany({
		where: and(
			inArray(
				eventCertificate.id,
				items.map((item) => item.certificateId),
			),
			isNull(eventCertificate.revokedAt),
		),
		with: {
			user: { columns: { name: true } },
			activity: { columns: { name: true } },
		},
	});

	const archive = archiver("zip", { zlib: { level: 9 } });
	const chunks: Buffer[] = [];
	const completed = new Promise<void>((resolve, reject) => {
		archive.on("data", (chunk: Buffer) => chunks.push(chunk));
		archive.on("end", () => resolve());
		archive.on("error", reject);
	});

	try {
		if (!exportRow.createdByUserId) {
			throw new Error("Exportação sem usuário criador.");
		}
		for (const certificate of certificates) {
			const result = await getCertificatePdf({
				certificateId: certificate.id,
				userId: exportRow.createdByUserId,
			});
			archive.append(Buffer.from(result.bytes), {
				name: result.fileName,
			});
		}
		await archive.finalize();
		await completed;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		await db
			.update(certificateExport)
			.set({ status: "failed", error: message.slice(0, 500) })
			.where(eq(certificateExport.id, exportId));
		return { status: "failed" as const };
	}

	const zip = Buffer.concat(chunks);
	const key = `certificate-zip/${exportRow.projectId}/${exportId}/${Date.now()}.zip`;
	await storage.putObject({
		key,
		bytes: new Uint8Array(zip),
		contentType: "application/zip",
	});
	const expiresAt = new Date(Date.now() + 60 * 60 * 1000);
	await db
		.update(certificateExport)
		.set({
			status: "ready",
			zipKey: key,
			expiresAt,
		})
		.where(eq(certificateExport.id, exportId));

	return { status: "ready" as const };
}

export async function getCertificateExport(exportId: string) {
	return db.query.certificateExport.findFirst({
		where: eq(certificateExport.id, exportId),
	});
}

export async function getCertificateExportDownloadUrl(
	exportId: string,
): Promise<string | null> {
	const exportRow = await getCertificateExport(exportId);
	if (!exportRow?.zipKey) return null;
	return storage.createPresignedGet(exportRow.zipKey, 3600);
}

function csvCell(value: unknown): string {
	const text = value === null || value === undefined ? "" : String(value);
	return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export async function exportCertificatesCsv(input: {
	projectId: string;
	filter: CertificateExportFilter;
}): Promise<{ csv: string; fileName: string }> {
	const [projectRow, rows] = await Promise.all([
		db.query.project.findFirst({
			where: eq(project.id, input.projectId),
			columns: { name: true },
		}),
		db.query.eventCertificate.findMany({
			where: and(
				eq(eventCertificate.projectId, input.projectId),
				input.filter.kind
					? eq(eventCertificate.kind, input.filter.kind)
					: undefined,
				input.filter.scope
					? eq(eventCertificate.scope, input.filter.scope)
					: undefined,
				input.filter.activityId
					? eq(eventCertificate.activityId, input.filter.activityId)
					: undefined,
			),
			with: {
				user: { columns: { name: true } },
				activity: { columns: { name: true } },
			},
			orderBy: (row, { asc }) => [asc(row.issuedAt)],
		}),
	]);

	const header = [
		"codigo",
		"nome",
		"tipo",
		"atividade",
		"carga_minutos",
		"carga_formatada",
		"status",
		"emitido_em",
		"revogado_em",
		"atividades_detalhe",
		"recepcao_detalhe",
	];
	const lines = rows.map((row) => {
		const breakdown = buildWorkloadBreakdown(row.snapshot);
		const detail = (group: "activity" | "reception" | "other") =>
			breakdown
				.filter((line) =>
					group === "activity"
						? line.group === "activity"
						: line.group !== "activity",
				)
				.map(
					(line) =>
						`${line.label}${line.meta ? ` (${line.meta})` : ""}: ${formatWorkloadMinutes(line.minutes)}`,
				)
				.join("; ");
		return [
			row.code,
			row.snapshot.holderName,
			row.kind,
			row.activity?.name ?? "",
			row.snapshot.workloadMinutes,
			`${Math.floor(row.snapshot.workloadMinutes / 60)}h${String(
				row.snapshot.workloadMinutes % 60,
			).padStart(2, "0")}`,
			row.revokedAt ? "revogado" : "valido",
			row.issuedAt.toISOString(),
			row.revokedAt?.toISOString() ?? "",
			detail("activity"),
			detail("reception"),
		]
			.map(csvCell)
			.join(",");
	});
	return {
		csv: `\uFEFF${[header.join(","), ...lines].join("\r\n")}`,
		fileName: `certificados-${slug(projectRow?.name ?? input.projectId)}.csv`,
	};
}

function slug(value: string): string {
	return value
		.normalize("NFD")
		.replace(/[\u0300-\u036f]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.replace(/^-+|-+$/g, "")
		.slice(0, 80);
}
