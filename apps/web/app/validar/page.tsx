import type { Metadata } from "next";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { ValidateCodeForm } from "./form";

export const metadata: Metadata = {
	title: "Validar certificado",
	description: "Verifique a autenticidade de um certificado do verifIC.",
};

export default function ValidatePage() {
	return (
		<main className="container-p flex min-h-dvh w-full items-center justify-center py-16">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<CardTitle>Validar certificado</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-6">
					<p className="text-muted-foreground text-sm">
						Digite o código impresso no certificado ou escaneie o QR
						Code. A verificação permite confirmar a autenticidade do
						certificado e acessar informações sobre o evento e o
						participante.
					</p>
					<ValidateCodeForm />
				</CardContent>
			</Card>
		</main>
	);
}
