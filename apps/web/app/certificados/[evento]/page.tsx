import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";

import { getProject } from "@/lib/data";

import { MyCertificatesContent } from "../content";
import { MyCertificatesSkeleton } from "../skeleton";

/**
 * Certificados de um evento: a URL é a do evento público com um prefixo
 * (`/<evento>` → `/certificados/<evento>`).
 *
 * `params` é dado de URL: lido fora de `<Suspense>`, ele amarra o App Shell a
 * um único link e a navegação deixa de ser instantânea
 * (`instant-shell-url-data`). A promessa desce inteira e o loader a resolve
 * dentro da fronteira — o mesmo desenho que a lista tinha quando o filtro
 * vinha em `searchParams`. O slug é resolvido no servidor porque a emissão
 * trabalha com o id: `getMyCertificateOffer` exige `uuid`.
 */
export default function EventCertificatesPage({
	params,
}: PageProps<"/certificados/[evento]">) {
	return (
		<Suspense fallback={<MyCertificatesSkeleton withTabs />}>
			<EventCertificates params={params} />
		</Suspense>
	);
}

export async function generateMetadata({
	params,
}: PageProps<"/certificados/[evento]">): Promise<Metadata> {
	const { evento } = await params;
	const result = await getProject(evento);

	if (!result?.project) return {};

	return { title: `Meus certificados · ${result.project.name}` };
}

async function EventCertificates({
	params,
}: Pick<PageProps<"/certificados/[evento]">, "params">) {
	const { evento } = await params;
	// Cacheada (`"use cache"`): não prende a requisição.
	const result = await getProject(evento);

	// Slug desconhecido é 404, não "nenhum certificado": a página não existe.
	if (!result?.project) notFound();

	return (
		<MyCertificatesContent
			projectId={result.project.id}
			eventName={result.project.name}
		/>
	);
}
