import { type NextRequest, NextResponse } from "next/server";

import { loadSigningIdentity } from "@verific/api/signatures/signing-identity";

/**
 * Certificado público da identidade que sela os PDFs.
 *
 * Sem este download, o selo é criptograficamente válido mas o leitor de PDF
 * mostra "identidade desconhecida" e a assinatura aparece como inválida para
 * quem não tem o certificado na cadeia de confiança. Publicar o DER é o que
 * fecha o ciclo de verificação fora do nosso sistema:
 *
 *  1. a página `/validar` mostra o fingerprint;
 *  2. o arquivo baixado aqui tem que ter esse mesmo fingerprint;
 *  3. importado no Adobe, o painel de assinaturas passa a mostrar o nome do
 *     emissor em vez de um aviso.
 *
 * **Nada de segment config.** Com `cacheComponents` (ver `next.config.ts`),
 * `export const dynamic`/`revalidate`/`fetchCache` são erro de build — a
 * classificação da rota é inferida. Esta rota lê a requisição (para o `ETag`),
 * então é dinâmica por construção; o cache fica só no cabeçalho, que é do
 * cliente e da borda.
 *
 * O `ETag` é o fingerprint do certificado: ele só muda quando trocamos a
 * identidade, e aí um download repetido responde `304` em vez de 829 bytes.
 */

export async function GET(
	request: NextRequest,
): Promise<NextResponse | Response> {
	let identity: Awaited<ReturnType<typeof loadSigningIdentity>>;
	try {
		identity = await loadSigningIdentity();
	} catch {
		// Produção sem P12 configurado: não há o que servir.
		return NextResponse.json(
			{ error: "Identidade de assinatura não configurada" },
			{ status: 503 },
		);
	}

	if (!identity) {
		return NextResponse.json(
			{ error: "Identidade de assinatura não configurada" },
			{ status: 503 },
		);
	}

	const etag = `"${identity.fingerprintSha256}"`;
	const headers = {
		etag,
		"cache-control": "public, max-age=3600",
		"x-certificate-sha256": identity.fingerprintSha256,
	};

	if (request.headers.get("if-none-match") === etag) {
		return new Response(null, { status: 304, headers });
	}

	const der = Buffer.from(identity.certificateDer);

	return new Response(new Uint8Array(der), {
		headers: {
			...headers,
			"content-type": "application/pkix-cert",
			"content-disposition": 'attachment; filename="verific-selo.cer"',
			"content-length": String(der.byteLength),
		},
	});
}
