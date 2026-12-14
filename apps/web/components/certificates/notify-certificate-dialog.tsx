"use client";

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

export interface NotifyCertificateTarget {
	userId: string;
	issuanceBatchId: string;
	holderName: string;
	/** Já recebeu o aviso deste lote: o envio é um reenvio. */
	notified: boolean;
}

interface Props {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	certificate: NotifyCertificateTarget | null;
	isPending?: boolean;
	onConfirm: (target: NotifyCertificateTarget) => void;
}

/**
 * Confirmação do aviso de certificados por e-mail.
 *
 * O e-mail é irreversível e sai para o titular: a confirmação diz para quem vai
 * e se é o primeiro aviso ou um reenvio, porque as duas coisas assustam de
 * formas diferentes — a primeira pode chegar antes de a organização ter
 * conferido o PDF, a segunda é uma decisão deliberada de mandar de novo.
 */
export function NotifyCertificateDialog({
	open,
	onOpenChange,
	certificate,
	isPending = false,
	onConfirm,
}: Props) {
	if (!certificate) return null;

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[480px]">
				<DialogHeader hasCloseButton>
					<DialogTitle>
						{certificate.notified
							? "Avisar de novo"
							: "Avisar por e-mail"}
					</DialogTitle>
					<DialogDescription>
						{certificate.notified
							? `${certificate.holderName} já foi avisado deste lote. O reenvio manda outra mensagem, com os mesmos certificados.`
							: `${certificate.holderName} recebe um e-mail com os certificados deste lote e o link para baixá-los.`}
					</DialogDescription>
				</DialogHeader>
				<DialogFooter>
					<Button
						type="button"
						variant="outline"
						onClick={() => onOpenChange(false)}
						disabled={isPending}
					>
						Cancelar
					</Button>
					<Button
						type="button"
						disabled={isPending}
						onClick={() => onConfirm(certificate)}
					>
						{isPending ? (
							<Loader2 className="animate-spin" />
						) : null}
						{certificate.notified ? "Reenviar" : "Enviar aviso"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
