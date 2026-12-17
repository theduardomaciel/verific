"use client";

import { StickyNotes } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CheckboxField } from "@/components/ui/checkbox-field";

import { cn } from "@/lib/utils";

import {
	optionKey,
	type CertificateOptionRef,
	type Option,
} from "./certificate-options";
import { OptionRow } from "./option-row";

interface AggregatedDocumentCardProps {
	options: Option[];
	/** Emitir o total fecha as partes: o aviso e o aceite obrigatório. */
	closesOthers: boolean;
	ackClosure: boolean;
	onAckClosureChange: (checked: boolean) => void;
	closureConsentId: string;
	onSelectOption: (option: Option) => void;
	onViewCertificate?: (option: CertificateOptionRef) => void;
}

/**
 * O documento oficial: cobre o evento inteiro e, quando a sobreposição é
 * restrita, fechar as partes é consequência de emiti-lo — por isso o aviso e o
 * aceite moram aqui.
 *
 * Enquanto ainda pode ser emitido o painel usa a cor da marca; sem emissão
 * possível (já emitido ou bloqueado pela sobreposição) ele fica neutro, para
 * não competir com o que a pessoa ainda pode emitir.
 */
export function AggregatedDocumentCard({
	options,
	closesOthers,
	ackClosure,
	onAckClosureChange,
	closureConsentId,
	onSelectOption,
	onViewCertificate,
}: AggregatedDocumentCardProps) {
	const issuable = options.some((option) => option.eligible);
	// Já emitido é o documento que a pessoa tem: o painel mantém a cor da
	// marca. Ele fica neutro só quando o agregado está bloqueado — as partes
	// já saíram e ele não é (nem pode ser) o documento dela.
	const issued = options.some(
		(option) => option.eligibility === "already_issued",
	);
	const highlighted = issuable || issued;
	const accent = highlighted ? "text-primary" : "text-muted-foreground";
	return (
		<div
			className={cn(
				"flex flex-col gap-3 rounded-lg border p-3",
				highlighted
					? "border-primary/40 bg-primary/5"
					: "border-muted-foreground/20 bg-muted/30",
			)}
		>
			<div className="flex flex-wrap items-center gap-2">
				<StickyNotes className={cn("h-4 w-4", accent)} />
				<span
					className={cn(
						"text-xs font-semibold tracking-wide uppercase",
						accent,
					)}
				>
					Documento agregado
				</span>
				<Badge
					variant="outline"
					className={cn(
						"ml-auto hidden md:block",
						highlighted
							? "border-primary/40 text-primary"
							: "border-muted-foreground/30 text-muted-foreground",
					)}
				>
					Cobre o evento inteiro
				</Badge>
			</div>
			{options.map((option) => (
				<OptionRow
					key={optionKey(option)}
					option={option}
					bordered={false}
					onSelect={() => onSelectOption(option)}
					onViewCertificate={onViewCertificate}
				/>
			))}
			{closesOthers ? (
				<div className="border-warning/30 bg-warning/5 flex flex-col gap-2 rounded-md border p-3 text-sm">
					<p className="font-medium">
						Este certificado cobre toda a sua carga horária
						acumulada durante o evento.
					</p>
					<p>
						Por isso, caso opte por emitir o certificado geral,{" "}
						<strong>
							não será possível emitir certificados individuais
							por atividade ou pela participação nos dias de
							evento
						</strong>
						. Caso prefira emitir os certificados individualmente,
						não prossiga com a emissão do certificado geral do
						evento.
					</p>
					<CheckboxField
						id={closureConsentId}
						className="items-start"
						checked={ackClosure}
						onCheckedChange={onAckClosureChange}
					>
						Entendo que, ao emitir o total do evento, não poderei
						emitir os certificados avulsos deste evento.
					</CheckboxField>
				</div>
			) : null}
		</div>
	);
}
