import { Suspense } from "react";

import { MyCertificatesContent } from "./content";
import { MyCertificatesSkeleton } from "./skeleton";

/**
 * `searchParams` é dado de requisição: lido fora de `<Suspense>` ele impede o
 * prerender da rota (`blocking-prerender-dynamic`). O loader resolve o filtro
 * dentro da fronteira; a lista (tRPC no cliente) entra por streaming.
 */
export default function MyCertificatesPage({
	searchParams,
}: PageProps<"/certificados">) {
	return (
		<Suspense fallback={<MyCertificatesSkeleton />}>
			<MyCertificatesLoader searchParams={searchParams} />
		</Suspense>
	);
}

async function MyCertificatesLoader({
	searchParams,
}: Pick<PageProps<"/certificados">, "searchParams">) {
	const params = await searchParams;
	const raw = params.evento;
	const eventFilter =
		typeof raw === "string" ? raw.trim() || undefined : undefined;

	return <MyCertificatesContent eventFilter={eventFilter} />;
}
