"use client";
import Image from "next/image";
import Link from "next/link";

import { BookOpen, ExternalLink, Mail } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
	ConfirmDialog,
	useConfirmDialog,
} from "@/components/ui/confirm-dialog";

import { CertificateGuideDialog } from "@/components/certificates/certificate-guide-dialog";
import { SettingsCard } from "@/components/settings/settings-card";

import { trpc } from "@/lib/trpc/react";
import CertificatePlaceholder from "@/public/images/certificate-placeholder.png";

import { ProjectSettingsSubscriptionsForm } from "./subscriptions-form";

interface Props {
	project: any;
}

export function ProjectSettingsPreferencesForm({ project }: Props) {
	const utils = trpc.useUtils();
	const { confirm, dialogProps } = useConfirmDialog();
	const archiveMutation = trpc.setProjectArchived.useMutation({
		onSuccess: async (result) => {
			await utils.getProject.invalidate();
			toast.success(
				result.archived
					? "Evento arquivado com sucesso!"
					: "Arquivamento revertido!",
			);
		},
		onError: (error) => {
			toast.error(error.message || "Erro ao alterar o arquivamento.");
		},
	});

	const archived = Boolean(project.isArchived);

	const onToggleArchive = async () => {
		const next = !archived;
		if (next) {
			const confirmed = await confirm({
				title: "Arquivar o evento?",
				description:
					"Os dados dos participantes serão congelados e o evento ficará apto à emissão de certificados. Você poderá desarquivar para corrigir informações.",
				confirmLabel: "Arquivar",
			});
			if (!confirmed) return;
		}
		try {
			await archiveMutation.mutateAsync({
				id: project.id,
				archived: next,
			});
		} catch {
			// O toast de erro já é exibido pelo onError.
		}
	};

	return (
		<div>
			<Card className="mb-6 flex flex-col items-start justify-center gap-6 p-6 md:flex-row md:items-center">
				<Image
					src={CertificatePlaceholder}
					className="max-w-1/3 flex-1 object-contain"
					alt="Certificado de exemplo"
				/>
				<div className="flex flex-1 flex-col items-center justify-start gap-4">
					<p className="text-foreground text-center text-xl font-semibold md:max-w-[70%]">
						Enviar certificação aos participantes
					</p>
					<Button asChild className="max-md:w-full" size={"lg"}>
						<Link href="/dashboard/certificates">
							<Mail className="mr-2 h-4 w-4" />
							Enviar certificados
						</Link>
					</Button>
					<CertificateGuideDialog
						archived={archived}
						trigger={
							<Button variant="ghost" size="sm">
								<BookOpen />
								Como funciona
							</Button>
						}
					/>
					<p className="text-muted-foreground text-center text-xs md:max-w-[80%]">
						{archived
							? "Evento arquivado. Revise a prévia e emita em Certificados."
							: "Arquive o evento para congelar os dados e liberar a emissão."}
					</p>
				</div>
			</Card>

			<ProjectSettingsSubscriptionsForm project={project} />

			{/* Archive event */}
			<SettingsCard
				title={archived ? "Evento arquivado" : "Arquivar Evento"}
				description={
					archived
						? "O evento está arquivado e os dados dos participantes estão congelados para a emissão de certificados. Desarquive para corrigir informações; depois arquive novamente."
						: "Arquive o evento para congelar os dados dos participantes e liberar a emissão de certificados. Você poderá reverter o arquivamento para fazer correções."
				}
				footer={{
					text: (
						<span className="flex flex-row gap-1.5">
							Saiba mais sobre o{" "}
							<Link
								className="text-primary hover:text-primary/80 underline"
								href={`/docs`}
							>
								<span className="flex flex-row items-center">
									Arquivamento de Projetos
									<ExternalLink className="ml-2 h-3 w-3" />
								</span>
							</Link>
						</span>
					),
					action: (
						<Button
							disabled={archiveMutation.isPending}
							onClick={onToggleArchive}
							variant={archived ? "outline" : "default"}
						>
							{archiveMutation.isPending
								? "Salvando…"
								: archived
									? "Desarquivar"
									: "Arquivar"}
						</Button>
					),
				}}
			/>

			<ConfirmDialog {...dialogProps} />
		</div>
	);
}
