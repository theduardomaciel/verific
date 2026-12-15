"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

import { cn } from "@/lib/utils";

/**
 * Caixa de seleção com o texto ao lado, clicável também pelo rótulo.
 *
 * O `Checkbox` do shadcn é um `button`, e nomear um botão exige
 * `aria-labelledby`: o `for` do rótulo não serve. O clique no texto, esse, o
 * navegador encaminha — em alguns, também para o botão, o que dispararia a
 * alternância duas vezes. Por isso o rótulo alterna e cancela o próprio
 * default: uma chamada só, no texto e na caixa.
 *
 * Dicas e links dentro do rótulo continuam com o próprio alvo.
 */
export function CheckboxField({
	id,
	checked,
	onCheckedChange,
	disabled,
	className,
	labelClassName,
	children,
}: {
	id: string;
	checked: boolean | "indeterminate";
	onCheckedChange: (checked: boolean) => void;
	disabled?: boolean;
	/** Linha inteira: alinhamento, espaçamento, largura. */
	className?: string;
	/** Texto do rótulo: tamanho, cor, cursor. */
	labelClassName?: string;
	children: React.ReactNode;
}) {
	const labelId = `${id}-label`;

	return (
		<div className={cn("flex items-center gap-2", className)}>
			<Checkbox
				id={id}
				aria-labelledby={labelId}
				checked={checked}
				disabled={disabled}
				onCheckedChange={(next) => onCheckedChange(next === true)}
			/>
			<Label
				id={labelId}
				htmlFor={id}
				className={cn(
					"text-sm leading-snug font-normal",
					disabled && "cursor-not-allowed",
					labelClassName,
				)}
				onClick={(event) => {
					const target = event.target;
					if (disabled) return;
					if (
						target instanceof Element &&
						target.closest("a,button,[role=button]")
					) {
						return;
					}
					// Sem isto o navegador encaminha o clique ao botão e a
					// alternância acontece duas vezes.
					event.preventDefault();
					onCheckedChange(checked !== true);
				}}
			>
				{children}
			</Label>
		</div>
	);
}
