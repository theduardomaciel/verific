import { NextResponse } from "next/server";

import {
	getCertificateExport,
	getCertificateExportDownloadUrl,
} from "@verific/api/certificates/exports";
import { getProjectAccess } from "@verific/api/project-access";

import { getRefreshingSession } from "@/lib/session";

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
	const exportRow = await getCertificateExport(id);
	if (!exportRow) {
		return NextResponse.json(
			{ error: "Exportação não encontrada." },
			{ status: 404 },
		);
	}
	const access =
		exportRow.createdByUserId === session.user.id
			? true
			: Boolean(
					await getProjectAccess(
						exportRow.projectId,
						session.user.id,
					),
				);
	if (!access) {
		return NextResponse.json({ error: "Sem permissão." }, { status: 403 });
	}
	if (exportRow.status !== "ready") {
		return NextResponse.json(
			{ error: "Exportação ainda não está pronta." },
			{ status: 409 },
		);
	}
	const url = await getCertificateExportDownloadUrl(id);
	if (!url) {
		return NextResponse.json(
			{ error: "Link indisponível." },
			{ status: 410 },
		);
	}
	return NextResponse.redirect(url, 302);
}
