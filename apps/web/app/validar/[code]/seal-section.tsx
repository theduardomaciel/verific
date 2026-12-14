import { ShieldAlert, ShieldCheck } from "lucide-react";

import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

/**
 * Bloco do selo na página de verificação.
 *
 * Ele existe para responder a pergunta que a página antiga não respondia: os
 * campos acima vêm do nosso banco, então provam o que *nós* dizemos sobre o
 * certificado, não que o PDF que a pessoa tem em mãos é aquele. O hash e a
 * assinatura PAdES fecham essa lacuna, e o bloco mostra os dois de forma que
 * dá para conferir no Adobe.
 *
 * Três estados, e a página nunca finge que são o mesmo:
 *
 * 1. **Selado** — assinatura verificável e hash publicado.
 * 2. **Selado só em B-B** — assinatura sem carimbo do tempo: prova que o
 *    arquivo é nosso, não prova *quando* ele passou a existir.
 * 3. **Sem selo** — PDF emitido antes do selo. Dizemos isso explicitamente em
 *    vez de omitir o bloco; silêncio aqui é lido como aprovação.
 */

export interface SealInfo {
	sealedAt: string | null;
	kind: string | null;
	pdfSha256: string | null;
	warnings: Array<{ code: string; message: string }>;
	identity: {
		commonName: string;
		fingerprintSha256: string;
		kind: "icp_brasil" | "self_issued";
		notAfter: string;
	} | null;
	certificateUrl: string;
}

const KIND_LABELS: Record<string, string> = {
	"B-B": "PAdES B-B (sem carimbo do tempo)",
	"B-T": "PAdES B-T (com carimbo do tempo)",
	"B-LT": "PAdES B-LT (com carimbo e informações de revogação)",
};

export function SealSection({ seal }: { seal: SealInfo }) {
	if (!seal.sealedAt) {
		return (
			<div className="border-warning/40 bg-warning/5 flex flex-col gap-2 rounded-lg border p-4">
				<p className="flex items-center gap-2 text-sm font-medium">
					<ShieldAlert className="text-warning h-4 w-4" />
					Sem selo digital
				</p>
				<p className="text-muted-foreground text-sm">
					Este certificado foi emitido antes do selo digital. Os dados
					acima continuam corretos, pois vêm do registro da
					instituição, mas o arquivo PDF não tem assinatura
					criptográfica: não há como atestar que ele não foi alterado
					fora do sistema. Solicite a reemissão se precisar dessa
					garantia.
				</p>
			</div>
		);
	}

	const selfIssued = seal.identity?.kind !== "icp_brasil";

	return (
		<div className="flex flex-col gap-3 rounded-lg border p-4">
			<p className="flex items-center gap-2 text-sm font-medium">
				<ShieldCheck className="h-4 w-4 text-emerald-600" />
				Selo digital
			</p>
			<p className="text-muted-foreground text-sm">
				O PDF é assinado criptograficamente pela instituição. Qualquer
				alteração no arquivo (nome, carga horária, datas) invalida a
				assinatura no leitor de PDF. Para conferir, baixe o arquivo,
				abra no Adobe Acrobat e consulte o painel de assinaturas.
			</p>

			<dl className="grid gap-3 text-sm sm:grid-cols-2">
				<div className="flex flex-col gap-0.5">
					<dt className="text-muted-foreground text-xs tracking-wide uppercase">
						Selado em
					</dt>
					<dd className="font-medium">
						{formatInstant(seal.sealedAt, DEFAULT_TIME_ZONE, {
							day: "2-digit",
							month: "long",
							year: "numeric",
							hour: "2-digit",
							minute: "2-digit",
						})}
					</dd>
				</div>
				<div className="flex flex-col gap-0.5">
					<dt className="text-muted-foreground text-xs tracking-wide uppercase">
						Perfil
					</dt>
					<dd className="font-medium">
						{KIND_LABELS[seal.kind ?? ""] ?? seal.kind ?? "—"}
					</dd>
				</div>
				{seal.identity ? (
					<>
						<div className="flex flex-col gap-0.5">
							<dt className="text-muted-foreground text-xs tracking-wide uppercase">
								Emissor
							</dt>
							<dd className="font-medium">
								{seal.identity.commonName}
							</dd>
						</div>
						<div className="flex flex-col gap-0.5">
							<dt className="text-muted-foreground text-xs tracking-wide uppercase">
								Validade do certificado
							</dt>
							<dd className="font-medium">
								{formatInstant(
									seal.identity.notAfter,
									DEFAULT_TIME_ZONE,
									{
										day: "2-digit",
										month: "long",
										year: "numeric",
									},
								)}
							</dd>
						</div>
					</>
				) : null}
			</dl>

			{seal.pdfSha256 ? (
				<div className="flex flex-col gap-1">
					<span className="text-muted-foreground text-xs tracking-wide uppercase">
						SHA-256 do arquivo
					</span>
					<code className="bg-muted/60 rounded-md px-2 py-1.5 font-mono text-xs break-all">
						{seal.pdfSha256}
					</code>
				</div>
			) : null}

			{seal.identity ? (
				<p className="text-muted-foreground text-xs">
					Impressão digital (SHA-256) do certificado:{" "}
					<code className="font-mono">
						{seal.identity.fingerprintSha256}
					</code>
				</p>
			) : null}

			{selfIssued ? (
				<p className="text-muted-foreground text-xs">
					A identidade deste selo é emitida pela própria instituição,
					não por uma autoridade certificadora. A assinatura é
					verificável e detecta alterações, mas não é uma assinatura
					qualificada ICP-Brasil: o leitor exibirá “identidade
					desconhecida” até que o certificado abaixo seja importado.
				</p>
			) : null}

			{seal.warnings.length > 0 ? (
				<ul className="text-muted-foreground list-disc pl-4 text-xs">
					{seal.warnings.map((warning) => (
						<li key={warning.code}>{warning.message}</li>
					))}
				</ul>
			) : null}

			{seal.identity ? (
				<a
					className="text-primary text-xs underline"
					href={seal.certificateUrl}
				>
					Baixar o certificado do selo (.cer)
				</a>
			) : null}
		</div>
	);
}
