"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";

import { LoaderCircle, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ValidateCodeForm() {
	const router = useRouter();
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isPending, startTransition] = useTransition();

	function submit(event: React.FormEvent) {
		event.preventDefault();
		if (isPending) return;
		const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
		if (normalized.length !== 12) {
			setError("Digite o código de 12 caracteres do certificado.");
			return;
		}
		setError(null);
		startTransition(() => {
			router.push(`/validar/${normalized}`);
		});
	}

	return (
		<form
			onSubmit={submit}
			aria-busy={isPending}
			className="flex w-full max-w-xl flex-col gap-3"
		>
			<label htmlFor="certificate-code" className="text-sm font-medium">
				Código de verificação
			</label>
			<div className="flex flex-col gap-2 sm:flex-row">
				<Input
					id="certificate-code"
					value={code}
					onChange={(event) => setCode(event.target.value)}
					placeholder="ABCD-EFGH-JKLM"
					autoComplete="off"
					autoCapitalize="characters"
					className="font-mono tracking-wider uppercase"
				/>
				<Button type="submit" disabled={isPending}>
					{isPending ? (
						<LoaderCircle className="h-4 w-4 animate-spin" />
					) : (
						<Search className="h-4 w-4" />
					)}
					Verificar
				</Button>
			</div>
			{error ? <p className="text-destructive text-sm">{error}</p> : null}
		</form>
	);
}
