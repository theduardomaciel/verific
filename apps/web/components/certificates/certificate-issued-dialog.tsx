"use client";

import { useState } from "react";

import { Download, Loader2, PartyPopper } from "lucide-react";
import { toast } from "sonner";

import type { CertificateKind } from "@verific/drizzle/certificate-template";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";

import { useDialogConfetti } from "@/hooks/use-dialog-confetti";
import { downloadCertificatePdf } from "@/lib/certificates/download";

import {
	CertificatePreview,
	type CertificatePreviewBranding,
} from "./certificate-preview";

export interface IssuedCertificate {
	id: string;
	code: string;
	/** O que o documento certifica; vira o título da prévia. */
	kind: CertificateKind;
	/** A opção já estava emitida: o diálogo mostra o documento existente. */
	alreadyIssued?: boolean;
}

interface Props {
	open: boolean;
	certificate: IssuedCertificate | null;
	/** Evento emissor: a prévia desenha o documento com a marca dele. */
	branding: CertificatePreviewBranding;
	onOpenChange: (open: boolean) => void;
	/**
	 * Leva à lista de certificados quando a tela tem uma aba para isso,
	 * recebendo o id do documento emitido para destacá-lo na lista.
	 */
	onViewCertificates?: (certificateId: string) => void;
}

/**
 * Sucesso da emissão, com confete: o documento é definitivo, então o momento
 * pede uma confirmação visível — o código para verificar a autenticidade e o
 * PDF na hora, sem sair da página.
 */
export function CertificateIssuedDialog({
	open,
	certificate,
	branding,
	onOpenChange,
	onViewCertificates,
}: Props) {
	// Confete só quando há documento: abrir o diálogo vazio não celebra nada.
	// A explosão é grande e fica por cima do diálogo (camada própria, z-index
	// padrão); a chuva fica atrás do fundo (z-40 < z-50 do overlay/conteúdo) e
	// cai a tela inteira antes de sumir.
	useDialogConfetti(open && certificate !== null, {
		explosionCount: 300,
		explosionSpread: 110,
		explosionStartVelocity: 55,
		rain: true,
		rainDelay: 700,
		rainTicks: 400,
		rainZIndex: 40,
	});
	const [downloading, setDownloading] = useState(false);

	if (!certificate) return null;
	// Desempacotado depois do guard: o tipo não-null vale nos closures abaixo.
	const { id, code, kind, alreadyIssued } = certificate;

	async function handleDownload() {
		if (downloading) return;
		setDownloading(true);
		try {
			await downloadCertificatePdf(id);
		} catch (error) {
			toast.error(
				error instanceof Error
					? error.message
					: "Não foi possível baixar o certificado.",
			);
		} finally {
			setDownloading(false);
		}
	}

	function handleViewCertificates() {
		onOpenChange(false);
		// O id vai junto: a lista abre destacando o documento que acabou de
		// ser emitido, não só a aba.
		onViewCertificates?.(id);
	}

	return (
		<Dialog open={open} onOpenChange={onOpenChange}>
			<DialogContent className="sm:max-w-[440px]">
				<DialogHeader hasCloseButton>
					<DialogTitle className="flex items-center gap-2">
						<PartyPopper className="text-primary h-5 w-5" />
						{alreadyIssued
							? "Você já tinha este certificado"
							: "Certificado emitido!"}
					</DialogTitle>
					<DialogDescription>
						{alreadyIssued
							? "Este é o documento que já estava emitido para você."
							: "Seu certificado foi emitido e já está disponível."}
					</DialogDescription>
				</DialogHeader>

				{/* Prévia, não o assunto da tela: até 3/4 da largura, para o
				    código e o botão de baixar caberem sem rolagem. */}
				<div className="mx-auto w-full max-w-[75%]">
					<CertificatePreview kind={kind} {...branding} />
				</div>

				<div className="bg-muted/50 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm">
					<span className="text-muted-foreground">
						Código de verificação
					</span>
					<Badge
						variant="outline"
						className="font-mono text-[0.7rem] font-normal tracking-tight"
					>
						{code.match(/.{1,4}/g)?.join("-")}
					</Badge>
				</div>

				<DialogFooter>
					{onViewCertificates ? (
						<Button
							type="button"
							variant="outline"
							onClick={handleViewCertificates}
						>
							Ver certificados
						</Button>
					) : null}
					<Button
						type="button"
						disabled={downloading}
						onClick={() => void handleDownload()}
					>
						{downloading ? (
							<Loader2 className="animate-spin" />
						) : (
							<Download />
						)}
						{downloading ? "Baixando…" : "Baixar PDF"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
