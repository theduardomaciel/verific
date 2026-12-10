import { beforeEach, describe, expect, it, vi } from "vitest";

const { projectFindFirst, activityFindFirst } = vi.hoisted(() => ({
	projectFindFirst: vi.fn(),
	activityFindFirst: vi.fn(),
}));

vi.mock("@verific/drizzle", () => ({
	db: {
		query: {
			project: { findFirst: projectFindFirst },
			activity: { findFirst: activityFindFirst },
		},
		select: vi.fn(),
	},
}));

import { z } from "@verific/zod";

import {
	createCallerFactory,
	createTRPCRouter,
	publicProcedure,
} from "../trpc";
import {
	isArchiveFreezeAllowed,
	resolveMutationProjectId,
} from "./archive-freeze";

const writeRouter = createTRPCRouter({
	write: publicProcedure
		.input(z.object({ projectId: z.string() }))
		.mutation(() => "ok"),
	writeActivity: publicProcedure
		.input(z.object({ activityId: z.string() }))
		.mutation(() => "ok"),
	setProjectArchived: publicProcedure
		.input(z.object({ id: z.string(), archived: z.boolean() }))
		.mutation(() => "ok"),
	issueCertificates: publicProcedure
		.input(z.object({ projectId: z.string() }))
		.mutation(() => "ok"),
	sendCertificateInvitations: publicProcedure
		.input(z.object({ projectId: z.string() }))
		.mutation(() => "ok"),
	createSignature: publicProcedure
		.input(z.object({ projectId: z.string() }))
		.mutation(() => "ok"),
});

const createCaller = createCallerFactory(writeRouter);

beforeEach(() => {
	vi.clearAllMocks();
});

describe("archive freeze", () => {
	it("bloqueia mutation de evento arquivado", async () => {
		projectFindFirst.mockResolvedValue({ isArchived: true });
		const caller = createCaller({ session: null });

		await expect(
			caller.write({ projectId: "project-1" }),
		).rejects.toMatchObject({ code: "PRECONDITION_FAILED" });
	});

	it("deixa passar evento não arquivado", async () => {
		projectFindFirst.mockResolvedValue({ isArchived: false });
		const caller = createCaller({ session: null });

		await expect(caller.write({ projectId: "project-1" })).resolves.toBe(
			"ok",
		);
	});

	it("deixa passar quando o evento não existe (o handler responde)", async () => {
		projectFindFirst.mockResolvedValue(null);
		const caller = createCaller({ session: null });

		await expect(caller.write({ projectId: "missing" })).resolves.toBe(
			"ok",
		);
	});

	it("permite desarquivar", async () => {
		projectFindFirst.mockResolvedValue({ isArchived: true });
		const caller = createCaller({ session: null });

		await expect(
			caller.setProjectArchived({ id: "project-1", archived: false }),
		).resolves.toBe("ok");
	});

	it("resolve o evento pela atividade", async () => {
		activityFindFirst.mockResolvedValue({ projectId: "project-1" });

		await expect(
			resolveMutationProjectId("writeActivity", {
				activityId: "activity-1",
			}),
		).resolves.toBe("project-1");
	});

	it("isenta as mutations do módulo de certificados", () => {
		expect(isArchiveFreezeAllowed("setProjectArchived")).toBe(true);
		// Os routers são mesclados na raiz: o path é o nome do procedimento,
		// sem o prefixo `certificates.`.
		for (const path of [
			"updateCertificateSettings",
			"saveCertificateTemplate",
			"renderCertificateSample",
			"issueCertificates",
			"startCertificateExport",
			"reissueCertificate",
			"revokeCertificate",
			"createSignature",
			"updateSignature",
			"deleteSignature",
		]) {
			expect(isArchiveFreezeAllowed(path)).toBe(true);
		}
		expect(isArchiveFreezeAllowed("requestImageUpload")).toBe(true);
		expect(isArchiveFreezeAllowed("updateActivity")).toBe(false);
	});

	it("não bloqueia a emissão em evento arquivado", async () => {
		projectFindFirst.mockResolvedValue({ isArchived: true });
		const caller = createCaller({ session: null });

		await expect(
			caller.issueCertificates({ projectId: "project-1" }),
		).resolves.toBe("ok");
	});

	/**
	 * O convite só existe para evento arquivado: o gate de emissão exige o
	 * arquivamento. Se o congelamento também bloquear, a ação fica impossível
	 * nos dois estados do evento.
	 */
	it("não bloqueia o convite em evento arquivado", async () => {
		projectFindFirst.mockResolvedValue({ isArchived: true });
		const caller = createCaller({ session: null });

		await expect(
			caller.sendCertificateInvitations({ projectId: "project-1" }),
		).resolves.toBe("ok");
	});
});
