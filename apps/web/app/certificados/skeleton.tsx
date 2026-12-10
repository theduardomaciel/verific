import { Skeleton } from "@/components/ui/skeleton";

/**
 * Espelha a geometria do header (`border-b` + `py-4`) enquanto o layout lê
 * `headers()` dentro do `<Suspense>`.
 */
export function CertificatesHeaderSkeleton() {
	return <div className="min-h-[68px] w-full border-b" aria-hidden />;
}

/** Estado de carregamento da lista de certificados (título + cards). */
export function MyCertificatesSkeleton() {
	return (
		<main className="container-p py-container-v flex flex-col gap-4">
			<Skeleton className="h-10 w-64" />
			<Skeleton className="h-48 w-full" />
		</main>
	);
}
