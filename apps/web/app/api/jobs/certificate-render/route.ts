import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { processCertificateExportItem } from "@verific/api/certificates/exports";
import { env } from "@verific/env";

import { readVerifiedQStashBody } from "@/lib/qstash";

export const maxDuration = 60;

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
	let certificateId: unknown;
	try {
		const parsed = JSON.parse(body) as {
			exportId?: unknown;
			certificateId?: unknown;
		};
		exportId = parsed.exportId;
		certificateId = parsed.certificateId;
	} catch {
		return NextResponse.json({ status: "no-op", reason: "invalid-body" });
	}
	if (typeof exportId !== "string" || typeof certificateId !== "string") {
		return NextResponse.json({ status: "no-op", reason: "invalid-body" });
	}
	try {
		return NextResponse.json(
			await processCertificateExportItem({ exportId, certificateId }),
		);
	} catch (error) {
		console.error("[certificate-render] falhou:", error);
		return NextResponse.json({ error: "Internal error" }, { status: 500 });
	}
}
