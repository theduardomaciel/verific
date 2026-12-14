import { P12Signer, type Signer } from "@libpdf/core";
import { createHash, X509Certificate } from "node:crypto";

import { env } from "@verific/env";

/**
 * Identidade do selo digital dos certificados.
 *
 * A chave privada nunca é do titular: é da instituição. O que o certificado
 * ganha aqui é o que o PDF não tinha — bytes que qualquer leitor consegue
 * verificar sem confiar no nosso banco.
 *
 * `P12Signer` do `@libpdf/core` aceita PKCS#12, então a mesma configuração
 * serve para os dois casos que interessam:
 *
 * - **ICP-Brasil e-CNPJ A1** (recomendado para produção): o selo valida no
 *   Adobe e vale como assinatura qualificada sob a MP 2.200-2/2001.
 * - **Autoemitida** (dev, ou quem ainda não comprou): a criptografia é real e a
 *   adulteração é detectável, mas o leitor mostra "identidade desconhecida"
 *   até alguém importar o certificado. A página `/validar` é a autoridade nesse
 *   caso, e o texto dela diz isso com todas as letras.
 *
 * Em produção a ausência da identidade é erro, não degradação silenciosa:
 * emitir certificado sem selo num evento real seria descobrir o problema na
 * hora em que alguém questiona a autenticidade.
 */

export interface SigningIdentity {
	signer: Signer;
	/** DER do certificado, para o download público e para o fingerprint. */
	certificateDer: Uint8Array;
	/** sha256 em hex, exibido na verificação. */
	fingerprintSha256: string;
	commonName: string;
	notAfter: Date;
	kind: "icp_brasil" | "self_issued";
}

let cached: SigningIdentity | null | undefined;

/** Só para os testes, que trocam a configuração entre casos. */
export function resetSigningIdentityCache(): void {
	cached = undefined;
}

export async function loadSigningIdentity(): Promise<SigningIdentity | null> {
	if (cached !== undefined) return cached;
	cached = await resolveIdentity();
	return cached;
}

async function resolveIdentity(): Promise<SigningIdentity | null> {
	const encoded = env.SIGNING_IDENTITY_P12;
	if (!encoded) {
		if (env.NODE_ENV === "production") {
			throw new Error(
				"[signatures] SIGNING_IDENTITY_P12 ausente: em produção o certificado não pode ser emitido sem selo digital. Configure a identidade (ver docs/certificates-signatures-implementation.md).",
			);
		}
		return null;
	}

	const bytes = Buffer.from(encoded, "base64");
	const signer = await P12Signer.create(
		new Uint8Array(bytes),
		env.SIGNING_IDENTITY_PASSPHRASE ?? "",
	);
	const certificateDer = signer.certificate;
	const certificate = new X509Certificate(Buffer.from(certificateDer));

	return {
		signer,
		certificateDer,
		fingerprintSha256: createHash("sha256")
			.update(certificateDer)
			.digest("hex"),
		commonName: commonNameOf(certificate.subject),
		notAfter: new Date(certificate.validTo),
		kind: env.SIGNING_IDENTITY_KIND ?? "self_issued",
	};
}

/**
 * Extrai o CN do `subject` do certificado.
 *
 * O `X509Certificate.subject` vem em texto multilinha ("CN=...,O=...,C=BR"),
 * sem parser de DN na API do Node; um regex sobre a linha do CN é suficiente
 * porque o valor é exibido, não interpretado.
 */
function commonNameOf(subject: string): string {
	const match = /^CN=(.+)$/m.exec(subject);
	return match?.[1]?.trim() ?? "certificado do emissor";
}
