import { MyCertificatesContent } from "./content";

export default async function MyCertificatesPage({
	searchParams,
}: PageProps<"/certificados">) {
	const params = await searchParams;
	const raw = params.evento;
	const eventFilter =
		typeof raw === "string" ? raw.trim() || undefined : undefined;

	return <MyCertificatesContent eventFilter={eventFilter} />;
}
