import { NextResponse } from "next/server";

import { TRPCError } from "@trpc/server";

import { readSignatureArt } from "@verific/api/certificates/signature-art";

import { getRefreshingSession } from "@/lib/session";

/**
 * GET /api/signatures/[id]/art
 *
 * Arte da assinatura para a prévia do editor. Sai sempre em PNG, com o fundo
 * chapado do arquivo já convertido em transparência — é o mesmo desenho que o
 * renderer do PDF usa, então a prévia não mente sobre o certificado. Exige
 * sessão e permissão de certificados no evento: a assinatura coletada por link
 * vive em balde privado. A miniatura da biblioteca não passa por aqui: ela é
 * uma chapa de exibição, com `SignatureArt` misturando o que veio no arquivo.
 *
 * O `v` na URL acompanha `updated_at` da linha; trocar a imagem muda o
 * endereço e derruba o cache do navegador.
 */

const UUID_RE =
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function statusFor(error: TRPCError): number {
	switch (error.code) {
		case "NOT_FOUND":
			return 404;
		case "FORBIDDEN":
			return 403;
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
	if (!UUID_RE.test(id)) {
		return NextResponse.json(
			{ error: "Assinatura não encontrada." },
			{ status: 404 },
		);
	}

	try {
		const art = await readSignatureArt({
			signatureId: id,
			userId: session.user.id,
		});
		if (!art) {
			return NextResponse.json(
				{ error: "Assinatura não encontrada." },
				{ status: 404 },
			);
		}
		return new Response(art.bytes as unknown as BodyInit, {
			status: 200,
			headers: {
				"Content-Type": "image/png",
				"Content-Length": String(art.bytes.length),
				"Cache-Control": "private, max-age=31536000, immutable",
			},
		});
	} catch (error) {
		if (error instanceof TRPCError) {
			return NextResponse.json(
				{ error: error.message },
				{ status: statusFor(error) },
			);
		}
		console.error("[signature-art] falhou:", error);
		return NextResponse.json(
			{ error: "Não foi possível ler a assinatura." },
			{ status: 500 },
		);
	}
}
