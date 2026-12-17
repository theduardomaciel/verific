"use client";

import { Separator } from "@/components/ui/separator";

import {
	optionKey,
	type ActivityGroup,
	type CertificateOptionRef,
	type Option,
} from "./certificate-options";
import { OptionRow } from "./option-row";

interface CertificatePartsSectionProps {
	parts: Option[];
	activityGroups: ActivityGroup[];
	onSelectOption: (option: Option) => void;
	onViewCertificate?: (option: CertificateOptionRef) => void;
}

/**
 * As partes do evento: a participação (só presença) e os documentos por
 * atividade, agrupados pelo tipo de vínculo.
 */
export function CertificatePartsSection({
	parts,
	activityGroups,
	onSelectOption,
	onViewCertificate,
}: CertificatePartsSectionProps) {
	return (
		<div className="flex flex-col gap-3">
			<div className="flex items-center gap-3">
				<Separator className="flex-1" />
				<span className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
					Partes do evento
				</span>
				<Separator className="flex-1" />
			</div>
			{parts.map((option) => (
				<OptionRow
					key={optionKey(option)}
					option={option}
					onSelect={() => onSelectOption(option)}
					onViewCertificate={onViewCertificate}
				/>
			))}
			{activityGroups.map((group) => (
				<div key={group.title} className="flex flex-col gap-2">
					<p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
						{group.title}
					</p>
					{group.options.map((option) => (
						<OptionRow
							key={optionKey(option)}
							option={option}
							onSelect={() => onSelectOption(option)}
							onViewCertificate={onViewCertificate}
						/>
					))}
				</div>
			))}
		</div>
	);
}
