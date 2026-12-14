import { MyCertificatesContent } from "./content";

/**
 * A lista inteira, sem filtro de evento. A versão de um evento só mora em
 * `./[evento]/page.tsx`: lá o evento vem da URL, então não há `searchParams`
 * para ler dentro de `<Suspense>` (`blocking-prerender-dynamic`).
 */
export default function MyCertificatesPage() {
	return <MyCertificatesContent />;
}
