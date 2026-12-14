import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Esqueleto da página de assinatura: sem ele o card "salta" ao carregar. */
export function SigningSkeleton() {
	return (
		<div className="container-d py-container-v flex min-h-dvh items-start justify-center">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<Skeleton className="h-6 w-56" />
					<Skeleton className="h-4 w-40" />
				</CardHeader>
				<CardContent className="flex flex-col gap-4">
					<Skeleton className="h-4 w-full" />
					<Skeleton className="h-4 w-5/6" />
					<Skeleton className="h-28 w-full rounded-md" />
					<Skeleton className="h-10 w-48" />
				</CardContent>
			</Card>
		</div>
	);
}
