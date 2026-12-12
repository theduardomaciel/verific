import { NextResponse } from "next/server";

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
 * O `Cache-Control` é alto porque o certificado só muda quando trocamos a
 * identidade; um cache curto faria cada download parecer lento à toa.
 */

export const dynamic = "force-dynamic";

export async function GET(): Promise<NextResponse | Response> {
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

	const der = Buffer.from(identity.certificateDer);

	return new Response(new Uint8Array(der), {
		headers: {
			"content-type": "application/pkix-cert",
			"content-disposition": 'attachment; filename="verific-selo.cer"',
			"content-length": String(der.byteLength),
			"cache-control": "public, max-age=3600",
			"x-certificate-sha256": identity.fingerprintSha256,
		},
	});
}
