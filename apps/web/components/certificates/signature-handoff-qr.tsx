"use client";

import { useEffect } from "react";

import { QRCodeSVG } from "qrcode.react";

import { Button } from "@/components/ui/button";

import { trpc } from "@/lib/trpc/react";

/**
 * QR de passagem para o celular.
 *
 * O que vai no QR é um **código de sessão** de 120 s e uso único, não o link de
 * assinatura. A diferença importa: um print da tela com o link dentro seria uma
 * credencial transferível, e o convite é intransferível por desenho. Assim, quem
 * fotografar a tela pode até reivindicar a passagem, mas continua precisando do
 * código enviado para a caixa de e-mail do signatário.
 *
 * O `deviceSecret` fica só na memória desta aba e não aparece no QR: é ele que
 * autoriza o polling, então quem vê o código não acompanha a sessão.
 */

export interface HandoffQrProps {
	code: string;
	handoffId: string;
	deviceSecret: string;
	/** Em milissegundos, para o texto de validade. */
	ttlSeconds: number;
	onRestart: () => void;
	/**
	 * Avisa a página que a sessão passou a estar no celular. Enquanto isso for
	 * verdade, o outro aparelho não pode pedir código: o pedido sobrescreve o
	 * código que o celular está digitando, e confirmar aqui fixa a impressão
	 * digital deste aparelho, derrubando a assinatura do celular.
	 */
	onClaimedChange?: (claimed: boolean) => void;
}

export function SignatureHandoffQr({
	code,
	handoffId,
	deviceSecret,
	ttlSeconds,
	onRestart,
	onClaimedChange,
}: HandoffQrProps) {
	const poll = trpc.pollSignatureHandoff.useQuery(
		{ handoffId, deviceSecret },
		{
			// O computador só descobre que o celular pegou a sessão por polling.
			refetchInterval: (query) =>
				query.state.data?.status === "pending" ? 2000 : false,
			refetchOnWindowFocus: false,
		},
	);

	const status = poll.data?.status ?? "pending";

	useEffect(() => {
		onClaimedChange?.(status === "claimed");
	}, [status, onClaimedChange]);

	const url =
		typeof window === "undefined"
			? ""
			: `${window.location.origin}/assinar/h/${code}`;

	if (status === "claimed") {
		return (
			<div className="rounded-md border p-4">
				<p className="text-sm font-medium">
					Convite transferido para o celular
				</p>
				<p className="text-muted-foreground text-sm">
					Continue no celular: falta confirmar o código enviado por
					e-mail e assinar. Você pode fechar esta aba.
				</p>
			</div>
		);
	}

	if (status === "consumed") {
		return (
			<div className="rounded-md border p-4">
				<p className="text-sm font-medium">Assinado no celular</p>
				<p className="text-muted-foreground text-sm">
					A assinatura foi registrada no celular.
				</p>
			</div>
		);
	}

	if (status === "expired") {
		return (
			<div className="flex flex-col gap-3 rounded-md border p-4">
				<p className="text-sm font-medium">O código expirou</p>
				<p className="text-muted-foreground text-sm">
					Ele é válido por {formatTtl(ttlSeconds)}. Gere outro para
					continuar no celular.
				</p>
				<Button type="button" variant="outline" onClick={onRestart}>
					Gerar novo QR code
				</Button>
			</div>
		);
	}

	return (
		<div className="flex flex-col items-center gap-3 rounded-md border p-4">
			{url ? (
				<QRCodeSVG
					className="rounded-sm bg-white p-3"
					value={url}
					width={200}
					height={200}
				/>
			) : null}
			<p className="text-muted-foreground text-center text-xs">
				Aponte a câmera do celular. O código é válido por{" "}
				{formatTtl(ttlSeconds)} e só pode ser usado uma vez.
			</p>
			<code className="bg-muted rounded px-2 py-1 font-mono text-sm tracking-widest">
				{code}
			</code>
			<Button type="button" size="sm" variant="ghost" onClick={onRestart}>
				Gerar outro
			</Button>
		</div>
	);
}

/**
 * Prazo em linguagem de quem lê: 120 segundos viram "2 minutos". O número cru
 * de segundos só interessa ao código.
 */
function formatTtl(seconds: number): string {
	if (seconds >= 60 && seconds % 60 === 0) {
		const minutes = seconds / 60;
		return `${minutes} ${minutes === 1 ? "minuto" : "minutos"}`;
	}
	return `${seconds} segundos`;
}
