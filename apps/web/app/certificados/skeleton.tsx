import { Skeleton } from "@/components/ui/skeleton";

/**
 * Espelha a geometria do header (`border-b` + `py-4`) enquanto o layout lê
 * `headers()` dentro do `<Suspense>`.
 */
export function CertificatesHeaderSkeleton() {
	return <div className="min-h-[68px] w-full border-b" aria-hidden />;
}

interface MyCertificatesSkeletonProps {
	/** Rota de um evento: o seletor de abas aparece ao lado do título. */
	withTabs?: boolean;
}

/**
 * Espelha a geometria da lista: título, subtítulo, seletor de abas (só na
 * rota do evento) e o primeiro card. Mesmas medidas do conteúdo —
 * `container-p py-container-v`, `gap-6` e cards `rounded-xl` — para o
 * esqueleto não deslocar o que chega depois.
 */
export function MyCertificatesSkeleton({
	withTabs = false,
}: MyCertificatesSkeletonProps) {
	return (
		<main className="container-p py-container-v flex flex-col gap-6">
			<div className="flex flex-col gap-6">
				<div className="flex flex-wrap items-center justify-between gap-4">
					<div className="flex flex-col gap-2">
						<Skeleton className="h-7 w-56" />
						<Skeleton className="h-4 w-72 max-w-full" />
					</div>
					{withTabs ? (
						<Skeleton className="h-9 w-full rounded-lg sm:w-60" />
					) : null}
				</div>
				<Skeleton className="h-44 w-full rounded-xl" />
			</div>
		</main>
	);
}
