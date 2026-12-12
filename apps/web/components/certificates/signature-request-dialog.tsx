"use client";

import { type FormEvent, useState } from "react";

import { toast } from "sonner";

import { isValidCpf } from "@verific/api/cpf";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { CpfInput, Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { trpc } from "@/lib/trpc/react";

/**
 * Convite de assinatura.
 *
 * Pede o mínimo que o certificado precisa imprimir (nome, cargo) mais o
 * endereço que recebe o link. O CPF é opcional de propósito: ele aumenta a
 * força da evidência, mas exigir documento de todo coordenador de evento
 * travaria a adoção, e a obrigação legal para um certificado de extensão é
 * *simples* (Lei 14.063/2020, art. 4º, I).
 */

export interface SignatureRequestDialogProps {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	projectId: string;
}

export function SignatureRequestDialog({
	open,
	onOpenChange,
	projectId,
}: SignatureRequestDialogProps) {
	const utils = trpc.useUtils();
	const create = trpc.createSignatureRequest.useMutation({
		onSuccess: async (created) => {
			await utils.listSignatureRequests.invalidate({ projectId });
			toast.success(`Convite enviado para ${created.signerEmail}.`);
			onOpenChange(false);
		},
		onError: (error) => toast.error(error.message),
	});

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[520px]">
				<SignatureRequestForm
					key={open ? "open" : "closed"}
					pending={create.isPending}
					onCancel={() => onOpenChange(false)}
					onSubmit={(values) =>
						create.mutate({ projectId, ...values })
					}
				/>
			</DialogContent>
		</Dialog>
	);
}

interface FormValues {
	signerName: string;
	signerEmail: string;
	signerTitle?: string;
	signerRole?: string;
	signerCpf?: string;
}

function SignatureRequestForm({
	pending,
	onCancel,
	onSubmit,
}: {
	pending: boolean;
	onCancel: () => void;
	onSubmit: (values: FormValues) => void;
}) {
	const [signerName, setSignerName] = useState("");
	const [signerEmail, setSignerEmail] = useState("");
	const [signerTitle, setSignerTitle] = useState("");
	const [signerRole, setSignerRole] = useState("");
	const [signerCpf, setSignerCpf] = useState("");

	// O CPF é opcional, mas meio CPF não é CPF: sem esta conferência o servidor
	// recusaria o convite inteiro com uma mensagem que não aponta o campo.
	const cpfError =
		signerCpf.length === 0
			? null
			: signerCpf.length !== 11
				? "Informe os 11 dígitos do CPF."
				: isValidCpf(signerCpf)
					? null
					: "CPF inválido.";

	const canSubmit =
		signerName.trim().length >= 2 &&
		/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(signerEmail.trim()) &&
		cpfError === null &&
		!pending;

	function submit(event: FormEvent) {
		event.preventDefault();
		if (!canSubmit) return;
		onSubmit({
			signerName: signerName.trim(),
			signerEmail: signerEmail.trim(),
			signerTitle: signerTitle.trim() || undefined,
			signerRole: signerRole.trim() || undefined,
			signerCpf: signerCpf || undefined,
		});
	}

	return (
		<form className="flex flex-col gap-4" onSubmit={submit}>
			<DialogHeader>
				<DialogTitle>Convidar signatário</DialogTitle>
				<DialogDescription>
					A pessoa recebe um link pessoal e intransferível por e-mail.
					Para assinar, ela confirma um código enviado para a mesma
					caixa.
				</DialogDescription>
			</DialogHeader>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor="signer-name">Nome</Label>
				<Input
					id="signer-name"
					value={signerName}
					placeholder="Ex.: Profa. Ana Souza"
					disabled={pending}
					onChange={(event) => setSignerName(event.target.value)}
				/>
			</div>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor="signer-email">E-mail</Label>
				<Input
					id="signer-email"
					type="email"
					value={signerEmail}
					placeholder="ana.souza@ufal.br"
					disabled={pending}
					onChange={(event) => setSignerEmail(event.target.value)}
				/>
				<p className="text-muted-foreground text-xs">
					É para este endereço que vai o código de confirmação.
					Confira antes de enviar: o link não funciona sem ele.
				</p>
			</div>

			<div className="grid gap-4 sm:grid-cols-2">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="signer-title">Cargo</Label>
					<Input
						id="signer-title"
						value={signerTitle}
						placeholder="Coordenação geral"
						disabled={pending}
						onChange={(event) => setSignerTitle(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor="signer-role">Função no evento</Label>
					<Input
						id="signer-role"
						value={signerRole}
						placeholder="coordenação"
						disabled={pending}
						onChange={(event) => setSignerRole(event.target.value)}
					/>
				</div>
			</div>

			<div className="flex flex-col gap-1.5">
				<Label htmlFor="signer-cpf">CPF (opcional)</Label>
				<CpfInput
					id="signer-cpf"
					value={signerCpf}
					disabled={pending}
					aria-invalid={cpfError !== null}
					onChange={setSignerCpf}
				/>
				<p
					className={
						cpfError
							? "text-destructive text-xs"
							: "text-muted-foreground text-xs"
					}
				>
					{cpfError ??
						"Com o CPF, o convite mostra os últimos dígitos para a pessoa confirmar que o pedido é dela. Sem ele, a conferência fica no e-mail."}
				</p>
			</div>

			<DialogFooter>
				<Button
					type="button"
					variant="ghost"
					onClick={onCancel}
					disabled={pending}
				>
					Cancelar
				</Button>
				<Button type="submit" disabled={!canSubmit}>
					{pending ? "Enviando…" : "Enviar convite"}
				</Button>
			</DialogFooter>
		</form>
	);
}
