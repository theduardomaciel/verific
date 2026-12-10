"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";

import { LoaderCircle, Search } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CODE_LENGTH = 12;
const FORMATTED_CODE_LENGTH = CODE_LENGTH + 2;

function normalizeCode(value: string) {
	return value.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function formatCode(value: string) {
	return normalizeCode(value)
		.slice(0, CODE_LENGTH)
		.replace(/(.{4})(?=.)/g, "$1-");
}

/** Posição do cursor contando só os caracteres, ignorando os hífens. */
function caretForDigitPosition(digits: number) {
	if (digits <= 0) return 0;
	return Math.min(
		digits + Math.floor((digits - 1) / 4),
		FORMATTED_CODE_LENGTH,
	);
}

export function ValidateCodeForm() {
	const router = useRouter();
	const inputRef = useRef<HTMLInputElement>(null);
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isPending, startTransition] = useTransition();

	function handleCodeChange(event: React.ChangeEvent<HTMLInputElement>) {
		const input = event.target;
		const caret = input.selectionStart ?? input.value.length;
		const digitsBeforeCaret = normalizeCode(
			input.value.slice(0, caret),
		).length;
		const formatted = formatCode(input.value);
		setCode(formatted);

		// Reposiciona o cursor depois que o React aplica o valor formatado,
		// senão editar no meio do código manda o cursor para o fim.
		requestAnimationFrame(() => {
			const element = inputRef.current;
			if (!element) return;
			const position = caretForDigitPosition(digitsBeforeCaret);
			element.setSelectionRange(position, position);
		});
	}

	function submit(event: React.FormEvent) {
		event.preventDefault();
		if (isPending) return;
		const normalized = normalizeCode(code);
		if (normalized.length !== CODE_LENGTH) {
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
					ref={inputRef}
					id="certificate-code"
					value={code}
					onChange={handleCodeChange}
					maxLength={FORMATTED_CODE_LENGTH}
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
