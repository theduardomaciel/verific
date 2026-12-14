import type { Metadata } from "next";
import { Suspense } from "react";

import { SigningContent } from "./content";
import { SigningSkeleton } from "./skeleton";

/**
 * Página pública de assinatura (`/assinar/<token>`).
 *
 * `robots: noindex` porque a URL é uma credencial parcial: não deve aparecer em
 * busca nem em prévia de link. O token é derivado do pedido, então indexá-lo
 * seria publicar o convite.
 *
 * `params` é dado de requisição e só é lido dentro do `<Suspense>` — fora dele
 * amarraria o App Shell a um único link e a navegação deixaria de ser
 * instantânea (`instant-shell-url-data`).
 */
export const metadata: Metadata = {
	title: "Assinatura de certificados",
	robots: { index: false, follow: false },
};

export default function SigningPage({ params }: PageProps<"/assinar/[token]">) {
	return (
		<Suspense fallback={<SigningSkeleton />}>
			<SigningLoader params={params} />
		</Suspense>
	);
}

async function SigningLoader({
	params,
}: Pick<PageProps<"/assinar/[token]">, "params">) {
	const { token } = await params;
	return <SigningContent token={token} />;
}
