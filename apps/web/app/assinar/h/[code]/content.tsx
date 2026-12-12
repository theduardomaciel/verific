"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { toast } from "sonner";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { trpc } from "@/lib/trpc/react";

/**
 * Confirmação da passagem para o celular.
 *
 * A reivindicação só acontece no clique: abrir a página não consome o código.
 * Depois de reivindicar, o celular recebe o token do pedido e cai na mesma
 * página de assinatura — onde ainda vai precisar do código enviado por e-mail,
 * porque a reivindicação desarma a autenticação feita no computador.
 */
export function HandoffClaim({ code }: { code: string }) {
	const router = useRouter();
	const [error, setError] = useState<string | null>(null);
	const claim = trpc.claimSignatureHandoff.useMutation({
		onSuccess: ({ token }) => {
			router.replace(`/assinar/${token}`);
		},
		onError: (mutationError) => {
			setError(mutationError.message);
			toast.error(mutationError.message);
		},
	});

	return (
		<div className="container-d py-container-v flex min-h-dvh items-start justify-center">
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle className="text-xl">
						Continuar neste aparelho
					</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					{error ? (
						<Alert variant="destructive">
							<AlertTitle>Não foi possível continuar</AlertTitle>
							<AlertDescription>{error}</AlertDescription>
						</Alert>
					) : (
						<p className="text-sm">
							Você vai continuar a assinatura dos certificados
							neste aparelho. O código enviado por e-mail continua
							sendo necessário para concluir.
						</p>
					)}
					<Button
						type="button"
						onClick={() => claim.mutate({ code })}
						disabled={claim.isPending}
					>
						{claim.isPending
							? "Transferindo…"
							: "Sim, continuar aqui"}
					</Button>
				</CardContent>
			</Card>
		</div>
	);
}
