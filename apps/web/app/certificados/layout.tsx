import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";

import { Footer } from "@/components/footer";
import { UserNav } from "@/components/header/user-nav";

import { redirectToSignIn } from "@/lib/auth-redirect";
import { getSession } from "@/lib/session";
import Logo from "@/public/logo.svg";

import { CertificatesHeaderSkeleton } from "./skeleton";

export const metadata: Metadata = {
	title: "Meus certificados",
	robots: { index: false, follow: false },
};

/**
 * A sessão vem de `headers()`: lida fora de `<Suspense>` ela prende o App
 * Shell e o build falha com `blocking-prerender-dynamic`. O conteúdo lê
 * dentro da fronteira e o header entra por streaming.
 */
export default function CertificatesLayout({ children }: Props) {
	return (
		<Suspense fallback={<CertificatesHeaderSkeleton />}>
			<CertificatesLayoutContent>{children}</CertificatesLayoutContent>
		</Suspense>
	);
}

interface Props {
	children: React.ReactNode;
}

async function CertificatesLayoutContent({ children }: Props) {
	const session = await getSession();
	if (!session?.user) {
		await redirectToSignIn();
		return null;
	}

	return (
		<div className="flex w-full flex-1 flex-col">
			<header className="border-b">
				<div className="container-p flex w-full items-center justify-between py-4">
					<Link href="/certificados" prefetch={false}>
						<Logo className="h-6" />
					</Link>
					<UserNav user={session.user} showAccountActions={false} />
				</div>
			</header>
			{children}
			<Footer className="container-p" />
		</div>
	);
}
