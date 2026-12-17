"use client";

import { ArrowUpRight, Vote } from "lucide-react";

import { formatWorkloadMinutes } from "@verific/api/certificates/format";

import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { RadioGroupItem } from "@/components/ui/radio-group";

import { cn } from "@/lib/utils";

import {
	optionKey,
	type CertificateOptionRef,
	type Option,
} from "./certificate-options";

/** O que a opção cobre, quando o rótulo sozinho não basta. */
function describe(option: Option): string | null {
	switch (option.scope) {
		case "activity":
			return null;
		case "reception":
			return "Somente as horas de presença no evento (credenciamento), sem as atividades";
		case "event":
			switch (option.kind) {
				case "speaker":
					return "Carga horária de todas as atividades em que você foi palestrante";
				case "monitor":
					return "Carga horária de todas as atividades que você monitorou";
				default:
					return "Carga horária de todo o evento, incluindo as atividades das quais você participou e os dias de evento em que você esteve presente";
			}
		default:
			return null;
	}
}

interface OptionRowProps {
	option: Option;
	/** O documento oficial dispensa a borda: já está no painel destacado. */
	bordered?: boolean;
	/** Clique em qualquer lugar da linha (fora do botão) seleciona a opção. */
	onSelect?: () => void;
	onViewCertificate?: (option: CertificateOptionRef) => void;
}

/**
 * Uma linha do grupo de opções. O documento oficial dispensa a borda porque
 * já está dentro do painel destacado; as partes usam a borda padrão. A linha
 * inteira seleciona a opção quando ela é elegível.
 *
 * Já emitido: o rádio some (não há o que marcar), fica o ícone de concluído e
 * o botão que leva ao documento na aba de certificados. Bloqueio por
 * sobreposição (emitiu o total e sobrou parte, ou o contrário): a linha fica
 * apagada com cursor bloqueado, e o rádio continua visível e desabilitado.
 */
export function OptionRow({
	option,
	bordered = true,
	onSelect,
	onViewCertificate,
}: OptionRowProps) {
	const key = optionKey(option);
	const description = describe(option);
	// O estado estruturado diz o motivo: já emitido (rádio escondido, botão de
	// "Ver certificado") ou bloqueio por sobreposição (apagado + cursor bloqueado).
	const alreadyIssued =
		!option.eligible && option.eligibility === "already_issued";
	const blockedByOverlap =
		!option.eligible && option.eligibility === "overlap_blocked";
	return (
		<div
			className={cn(
				bordered
					? "flex items-start gap-3 rounded-md border p-3"
					: "flex items-start gap-3",
				blockedByOverlap && "cursor-not-allowed",
			)}
			onClick={() => {
				// Inelegível: o clique não seleciona nada (há um motivo na linha).
				if (!option.eligible) return;
				onSelect?.();
			}}
		>
			<div
				className={cn(
					"flex min-w-0 flex-1 items-start gap-3",
					blockedByOverlap && "opacity-60",
				)}
			>
				<RadioGroupItem
					id={`certificate-option-${key}`}
					value={key}
					disabled={!option.eligible}
					className={cn("mt-0.5", alreadyIssued && "hidden")}
				/>
				<div className="flex flex-col gap-0.5">
					<Label
						htmlFor={`certificate-option-${key}`}
						className="font-medium"
					>
						{alreadyIssued ? (
							<Vote className="text-primary mt-px inline-block h-4 w-4" />
						) : null}
						{option.label} ·{" "}
						{formatWorkloadMinutes(option.workloadMinutes)}
					</Label>
					{description ? (
						<span className="text-muted-foreground text-xs">
							{description}
						</span>
					) : null}
					{option.reason ? (
						<span className="text-muted-foreground text-xs">
							{option.reason}
						</span>
					) : null}
				</div>
			</div>
			{alreadyIssued && onViewCertificate ? (
				<Button
					type="button"
					variant="outline"
					size="sm"
					className="ml-auto shrink-0"
					onClick={(event) => {
						// O botão leva à lista: não deve selecionar a opção antes.
						event.stopPropagation();
						onViewCertificate(option);
					}}
				>
					<ArrowUpRight />
					Ver certificado
				</Button>
			) : null}
		</div>
	);
}
