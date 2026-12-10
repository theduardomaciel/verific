"use client";

import { type FormEvent, useState } from "react";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export interface ReissueCertificateTarget {
	id: string;
	snapshot: {
		holderName: string;
		workloadMinutes: number;
		roleLabel: string;
		activities: ReadonlyArray<{ title: string }>;
	};
}

export interface ReissueCertificateOverride {
	holderName?: string;
	workloadMinutes?: number;
	roleLabel?: string;
	activityTitle?: string;
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	certificate: ReissueCertificateTarget | null;
	isPending?: boolean;
	onSubmit: (override: ReissueCertificateOverride) => void;
}

export function ReissueCertificateDialog({
	open,
	onOpenChange,
	certificate,
	isPending = false,
	onSubmit,
}: Props) {
	if (!certificate) return null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[480px]">
				<ReissueCertificateForm
					key={certificate.id}
					certificate={certificate}
					isPending={isPending}
					onCancel={() => onOpenChange(false)}
					onSubmit={onSubmit}
				/>
			</DialogContent>
		</Dialog>
	);
}

interface FormProps {
	certificate: ReissueCertificateTarget;
	isPending: boolean;
	onCancel: () => void;
	onSubmit: (override: ReissueCertificateOverride) => void;
}

function ReissueCertificateForm({
	certificate,
	isPending,
	onCancel,
	onSubmit,
}: FormProps) {
	// Mounted inside DialogContent, so it is recreated with fresh values
	// whenever the dialog opens for a certificate.
	const [holderName, setHolderName] = useState(
		certificate.snapshot.holderName,
	);
	const [workloadMinutes, setWorkloadMinutes] = useState(
		String(certificate.snapshot.workloadMinutes),
	);
	const [roleLabel, setRoleLabel] = useState(certificate.snapshot.roleLabel);
	const [activityTitle, setActivityTitle] = useState(
		certificate.snapshot.activities[0]?.title ?? "",
	);
	const [recalculateWorkload, setRecalculateWorkload] = useState(false);

	const parsedWorkload = Number(workloadMinutes);
	const workloadInvalid =
		!recalculateWorkload &&
		workloadMinutes.trim() !== "" &&
		(!Number.isFinite(parsedWorkload) || parsedWorkload < 0);

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (workloadInvalid) return;
		onSubmit({
			holderName: holderName.trim() || undefined,
			workloadMinutes: recalculateWorkload
				? undefined
				: workloadMinutes.trim() === ""
					? undefined
					: parsedWorkload,
			roleLabel: roleLabel.trim() || undefined,
			activityTitle: activityTitle.trim() || undefined,
		});
	}

	return (
		<form className="flex flex-col gap-6" onSubmit={handleSubmit}>
			<DialogHeader hasCloseButton>
				<DialogTitle>Reemitir certificado</DialogTitle>
				<DialogDescription>
					Atualize os dados de {certificate.snapshot.holderName}. A
					emissão anterior será substituída e o código de verificação
					mudará.
				</DialogDescription>
			</DialogHeader>

			<div className="grid gap-4">
				<div className="grid gap-2">
					<Label htmlFor="reissue-holder-name">
						Nome no certificado
					</Label>
					<Input
						id="reissue-holder-name"
						value={holderName}
						onChange={(event) => setHolderName(event.target.value)}
						autoComplete="off"
					/>
				</div>

				<div className="grid gap-4 sm:grid-cols-2">
					<div className="grid gap-2">
						<Label htmlFor="reissue-workload">
							Carga horária (min)
						</Label>
						<Input
							id="reissue-workload"
							type="number"
							min={0}
							value={workloadMinutes}
							onChange={(event) =>
								setWorkloadMinutes(event.target.value)
							}
							disabled={recalculateWorkload}
							aria-invalid={workloadInvalid || undefined}
						/>
						{workloadInvalid ? (
							<p className="text-destructive text-xs">
								Informe um número válido.
							</p>
						) : null}
					</div>
					<div className="grid gap-2">
						<Label htmlFor="reissue-role">Função</Label>
						<Input
							id="reissue-role"
							value={roleLabel}
							onChange={(event) =>
								setRoleLabel(event.target.value)
							}
							autoComplete="off"
						/>
					</div>
				</div>

				<div className="flex items-start gap-3 rounded-md border p-3">
					<Checkbox
						id="reissue-recalculate-workload"
						className="mt-0.5"
						checked={recalculateWorkload}
						onCheckedChange={(checked) =>
							setRecalculateWorkload(checked === true)
						}
					/>
					<div className="flex flex-col gap-1">
						<Label htmlFor="reissue-recalculate-workload">
							Recalcular a carga horária
						</Label>
						<p className="text-muted-foreground text-xs">
							Usa as atividades assistidas e o crédito de recepção
							atual. O ajuste manual anterior de carga é
							descartado.
						</p>
					</div>
				</div>

				<div className="grid gap-2">
					<Label htmlFor="reissue-activity">
						Título da atividade
					</Label>
					<Input
						id="reissue-activity"
						value={activityTitle}
						onChange={(event) =>
							setActivityTitle(event.target.value)
						}
						placeholder="Opcional"
						autoComplete="off"
					/>
				</div>
			</div>

			<DialogFooter>
				<Button
					type="button"
					variant="outline"
					onClick={onCancel}
					disabled={isPending}
				>
					Cancelar
				</Button>
				<Button type="submit" disabled={isPending || workloadInvalid}>
					{isPending ? <Loader2 className="animate-spin" /> : null}
					{isPending ? "Reemitindo…" : "Reemitir"}
				</Button>
			</DialogFooter>
		</form>
	);
}
