import { Suspense } from "react";

import { loadEventBranding } from "./branding";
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
	// A marca do evento sai daqui, no servidor: o tema já chega resolvido e o
	// logo não vira uma segunda consulta no cliente.
	const branding = eventFilter ? await loadEventBranding(eventFilter) : null;

	return (
		<MyCertificatesContent eventFilter={eventFilter} branding={branding} />
	);
}
