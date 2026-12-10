import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/**
 * Espelha o card de resultado (título + grade de campos e link final) para
 * que a navegação renderize o App Shell imediatamente enquanto o loader lê
 * `params`, `headers()` e o certificado público.
 */
export function ValidateResultSkeleton() {
	return (
		<main className="container-p flex min-h-dvh w-full items-center justify-center py-16">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<Skeleton className="h-6 w-56" />
				</CardHeader>
				<CardContent className="flex flex-col gap-6">
					<div className="grid gap-4 sm:grid-cols-2">
						{Array.from({ length: 8 }).map((_, index) => (
							<div key={index} className="flex flex-col gap-0.5">
								<Skeleton className="h-3 w-20" />
								<Skeleton className="h-4 w-40" />
							</div>
						))}
					</div>
					<Skeleton className="h-4 w-48" />
				</CardContent>
			</Card>
		</main>
	);
}
