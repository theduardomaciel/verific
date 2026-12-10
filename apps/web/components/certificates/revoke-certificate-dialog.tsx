"use client";

import { type FormEvent, useState } from "react";

import { Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export interface RevokeCertificateTarget {
	id: string;
	snapshot: {
		holderName: string;
	};
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	certificate: RevokeCertificateTarget | null;
	isPending?: boolean;
	onSubmit: (reason: string) => void;
}

export function RevokeCertificateDialog({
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
				<RevokeCertificateForm
					key={certificate.id}
					holderName={certificate.snapshot.holderName}
					isPending={isPending}
					onCancel={() => onOpenChange(false)}
					onSubmit={onSubmit}
				/>
			</DialogContent>
		</Dialog>
	);
}

interface FormProps {
	holderName: string;
	isPending: boolean;
	onCancel: () => void;
	onSubmit: (reason: string) => void;
}

function RevokeCertificateForm({
	holderName,
	isPending,
	onCancel,
	onSubmit,
}: FormProps) {
	// Mounted inside DialogContent, so the reason starts empty on each open.
	const [reason, setReason] = useState("");

	const trimmedReason = reason.trim();
	const invalid = trimmedReason.length < 3;

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (invalid) return;
		onSubmit(trimmedReason);
	}

	return (
		<form className="flex flex-col gap-6" onSubmit={handleSubmit}>
			<DialogHeader hasCloseButton>
				<DialogTitle>Revogar certificado</DialogTitle>
				<DialogDescription>
					O certificado de {holderName} deixará de ser válido na
					validação pública. Informe o motivo para manter o registro
					da revogação.
				</DialogDescription>
			</DialogHeader>

			<div className="grid gap-2">
				<Label htmlFor="revoke-reason">Motivo da revogação</Label>
				<Textarea
					id="revoke-reason"
					value={reason}
					onChange={(event) => setReason(event.target.value)}
					placeholder="Ex.: dados incorretos no nome do participante"
					rows={4}
					required
					minLength={3}
					maxLength={500}
				/>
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
				<Button
					type="submit"
					variant="destructive"
					disabled={isPending || invalid}
				>
					{isPending ? <Loader2 className="animate-spin" /> : null}
					{isPending ? "Revogando…" : "Revogar"}
				</Button>
			</DialogFooter>
		</form>
	);
}
