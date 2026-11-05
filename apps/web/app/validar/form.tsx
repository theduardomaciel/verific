"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function ValidateCodeForm() {
	const router = useRouter();
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);

	function submit(event: React.FormEvent) {
		event.preventDefault();
		const normalized = code.toUpperCase().replace(/[^A-Z0-9]/g, "");
		if (normalized.length !== 12) {
			setError("Digite o código de 12 caracteres do certificado.");
			return;
		}
		setError(null);
		router.push(`/validar/${normalized}`);
	}

	return (
		<form onSubmit={submit} className="flex w-full max-w-xl flex-col gap-3">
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
				<Button type="submit">
					<Search className="mr-2 h-4 w-4" />
					Verificar
				</Button>
			</div>
			{error ? <p className="text-destructive text-sm">{error}</p> : null}
		</form>
	);
}
