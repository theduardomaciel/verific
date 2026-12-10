import { NextResponse } from "next/server";

import { TRPCError } from "@trpc/server";

import { getCertificatePdf } from "@verific/api/certificates/certificate-pdf";

import { getRefreshingSession } from "@/lib/session";

export const maxDuration = 60;

function statusFor(error: TRPCError): number {
	switch (error.code) {
		case "NOT_FOUND":
			return 404;
		case "FORBIDDEN":
			return 403;
		case "PRECONDITION_FAILED":
			return 410;
		default:
			return 500;
	}
}

export async function GET(
	_request: Request,
	{ params }: { params: Promise<{ id: string }> },
) {
	const { id } = await params;
	const session = await getRefreshingSession();
	if (!session?.user) {
		return NextResponse.json(
			{ error: "Não autenticado." },
			{ status: 401 },
		);
	}

	try {
		const result = await getCertificatePdf({
			certificateId: id,
			userId: session.user.id,
		});
		return new Response(result.bytes as unknown as BodyInit, {
			status: 200,
			headers: {
				"Content-Type": "application/pdf",
				"Content-Disposition": `attachment; filename="${result.fileName}"`,
				"Cache-Control": "private, no-store",
			},
		});
	} catch (error) {
		if (error instanceof TRPCError) {
			return NextResponse.json(
				{ error: error.message },
				{ status: statusFor(error) },
			);
		}
		console.error("[certificate-pdf] falhou:", error);
		return NextResponse.json(
			{ error: "Não foi possível gerar o certificado." },
			{ status: 500 },
		);
	}
}
