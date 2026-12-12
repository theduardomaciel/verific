import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getProject } from "@/lib/data";

import { MyCertificatesContent } from "../content";

/**
 * Certificados de um evento: a URL é a do evento público com um prefixo
 * (`/<evento>` → `/certificados/<evento>`).
 *
 * O slug é resolvido aqui porque a emissão trabalha com o id — nenhuma
 * procedure aceita slug, e `getMyCertificateOffer` exige `uuid`. `getProject`
 * é `"use cache"`, então a leitura não prende a requisição nem pede
 * `<Suspense>`, e o 404 sai antes de qualquer streaming.
 */
export async function generateMetadata({
	params,
}: PageProps<"/certificados/[evento]">): Promise<Metadata> {
	const { evento } = await params;
	const result = await getProject(evento);

	if (!result?.project) return {};

	return { title: `Meus certificados · ${result.project.name}` };
}

export default async function EventCertificatesPage({
	params,
}: PageProps<"/certificados/[evento]">) {
	const { evento } = await params;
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
