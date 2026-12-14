import type { Metadata } from "next";
import { Suspense } from "react";

import { SigningSkeleton } from "../../[token]/skeleton";
import { HandoffClaim } from "./content";

/**
 * Reivindicação do código do QR (`/assinar/h/<code>`).
 *
 * A reivindicação é **POST explícito**, nunca efeito de abrir a página: o
 * navegador e os visualizadores de link pré-carregam URLs, e um `GET` que
 * consumisse o código queimaria a passagem antes de a pessoa decidir usá-la. A
 * tela mostra o que está sendo transferido e espera o toque.
 */
export const metadata: Metadata = {
	title: "Continuar a assinatura no celular",
	robots: { index: false, follow: false },
};

export default function HandoffPage({
	params,
}: PageProps<"/assinar/h/[code]">) {
	return (
		<Suspense fallback={<SigningSkeleton />}>
			<HandoffLoader params={params} />
		</Suspense>
	);
}

async function HandoffLoader({
	params,
}: Pick<PageProps<"/assinar/h/[code]">, "params">) {
	const { code } = await params;
	return <HandoffClaim code={code} />;
}
