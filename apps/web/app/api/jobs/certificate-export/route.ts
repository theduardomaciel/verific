import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { bundleCertificateExport } from "@verific/api/certificates/exports";
import { env } from "@verific/env";

import { readVerifiedQStashBody } from "@/lib/qstash";

export const maxDuration = 120;

export async function POST(request: NextRequest): Promise<NextResponse> {
	if (!env.QSTASH_CURRENT_SIGNING_KEY) {
		return NextResponse.json(
			{ error: "Signing keys not configured" },
			{ status: 500 },
		);
	}
	const body = await readVerifiedQStashBody(request);
	if (body === null) {
		return NextResponse.json(
			{ error: "Invalid signature" },
			{ status: 401 },
		);
	}
	let exportId: unknown;
	try {
		exportId = (JSON.parse(body) as { exportId?: unknown }).exportId;
	} catch {
		return NextResponse.json({ status: "no-op", reason: "invalid-body" });
	}
	if (typeof exportId !== "string") {
		return NextResponse.json({ status: "no-op", reason: "invalid-body" });
	}
	try {
		return NextResponse.json(await bundleCertificateExport(exportId));
	} catch (error) {
		console.error("[certificate-export] falhou:", error);
		return NextResponse.json({ error: "Internal error" }, { status: 500 });
	}
}
