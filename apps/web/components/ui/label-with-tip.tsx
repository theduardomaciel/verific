"use client";

import { InfoTip } from "@/components/ui/info-tip";
import { Label } from "@/components/ui/label";

import { cn } from "@/lib/utils";

/**
 * Título de campo cuja explicação fica num tooltip ao lado, não num parágrafo
 * abaixo do controle.
 *
 * O texto de ajuda deixa de disputar espaço com o formulário e continua
 * acessível pelo ícone (diálogo no mobile). Use este componente sempre que a
 * frase só explicar o que o controle faz: rótulos curtos na tela, explicação
 * sob demanda.
 */
export function LabelWithTip({
	htmlFor,
	tip,
	tipLabel,
	className,
	children,
}: {
	htmlFor?: string;
	tip: string;
	/** Nome do que o tooltip explica, lido pelo leitor de tela. */
	tipLabel?: string;
	className?: string;
	children: React.ReactNode;
}) {
	return (
		<Label htmlFor={htmlFor} className={cn("gap-1.5", className)}>
			{children}
			<InfoTip text={tip} label={tipLabel} />
		</Label>
	);
}
