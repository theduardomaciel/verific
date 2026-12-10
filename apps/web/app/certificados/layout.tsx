import type { Metadata } from "next";
import Link from "next/link";

import { Footer } from "@/components/footer";
import { UserNav } from "@/components/header/user-nav";

import { redirectToSignIn } from "@/lib/auth-redirect";
import { getSession } from "@/lib/session";
import Logo from "@/public/logo.svg";

export const metadata: Metadata = {
	title: "Meus certificados",
	robots: { index: false, follow: false },
};

export default async function CertificatesLayout({
	children,
}: {
	children: React.ReactNode;
}) {
	const session = await getSession();
	if (!session?.user) {
		await redirectToSignIn();
		return null;
	}

	return (
		<div className="flex w-full flex-1 flex-col">
			<header className="border-b">
				<div className="container-p flex w-full items-center justify-between py-4">
					<Link href="/" prefetch={false}>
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
