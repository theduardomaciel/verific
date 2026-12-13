"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import {
	Archive,
	ArrowRight,
	Award,
	BookOpen,
	FileBadge,
	Mail,
	Settings2,
	ShieldCheck,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";

const STEPS = [
	{
		icon: Settings2,
		title: "1. Configure o evento",
		description:
			"Em Configurações → Certificados, defina instituição emissora, edição, modalidade, crédito de participação no evento e carga mínima.",
	},
	{
		icon: FileBadge,
		title: "2. Monte o modelo",
		description:
			"Envie a arte A4 paisagem, posicione nome, textos e o bloco de verificação. O modelo só fica pronto com verificação (QR e/ou código).",
	},
	{
		icon: Archive,
		title: "3. Arquive o evento",
		description:
			"O arquivamento congela inscrições e presenças. A emissão só é liberada depois dele; você pode desarquivar para corrigir.",
	},
	{
		icon: Award,
		title: "4. Emita",
		description:
			"Em Certificados, revise a carga calculada (com o detalhamento de atividades e participação no evento), ajuste exceções e selecione quem recebe. Os dados são congelados no momento da emissão.",
	},
	{
		icon: Mail,
		title: "5. Entregue e valide",
		description:
			"Cada pessoa recebe por e-mail o link da página de certificados, e a página de verificação confirma a autenticidade pelo código ou pelo QR.",
	},
];

export function CertificateGuideDialog({
	trigger,
	archived,
}: {
	trigger?: React.ReactNode;
	archived?: boolean;
}) {
	// O guia aparece em três telas; o rodapé não oferece o caminho de casa
	// para quem já está nela.
	const pathname = usePathname();
	const atCertificates = pathname === "/dashboard/certificates";
	const atPreferences = pathname === "/dashboard/settings/preferences";

	return (
		<Dialog>
			<DialogTrigger asChild>
				{trigger ?? (
					<Button variant="outline">
						<BookOpen />
						Como funciona
					</Button>
				)}
			</DialogTrigger>
			<DialogContent className="max-h-[85svh] overflow-y-auto sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Como funcionam os certificados</DialogTitle>
					<DialogDescription>
						Leva somente alguns minutos para gerar os certificados e
						nenhum dado é editado à mão: tudo vem dos dados do
						evento, como perfil, inscrição e presença.
					</DialogDescription>
				</DialogHeader>

				<ol className="flex flex-col gap-4">
					{STEPS.map((step) => (
						<li key={step.title} className="flex gap-3">
							<span className="bg-muted flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
								<step.icon className="h-4 w-4" />
							</span>
							<div className="flex flex-col gap-0.5">
								<span className="text-sm font-semibold">
									{step.title}
								</span>
								<span className="text-muted-foreground text-sm">
									{step.description}
								</span>
							</div>
						</li>
					))}
				</ol>

				<div className="bg-muted/40 flex flex-col gap-2 rounded-md border p-3 text-sm">
					<p className="flex items-center gap-2 font-medium">
						<ShieldCheck className="h-4 w-4" />
						Boas práticas
					</p>
					<ul className="text-muted-foreground list-disc pl-5">
						<li>
							Peça às pessoas para revisar o nome antes do
							arquivamento; depois, só a organização corrige via
							reemissão.
						</li>
						<li>
							Use o botão “Gerar amostra” no editor para comparar
							o PDF final com a arte.
						</li>
						<li>
							O QR precisa de pelo menos 15 mm e fundo claro para
							ler bem no papel.
						</li>
						<li>
							O total do evento é o total oficial; os certificados
							por atividade são partes dele e não devem ser
							somados. A exclusividade já vem ativada por padrão
							em Configurações → Certificados; se for desativada,
							a mesma pessoa pode acumular os dois documentos e
							somá-los por conta própria.
						</li>
					</ul>
					{archived === false ? (
						<p className="text-amber-700 dark:text-amber-400">
							Este evento ainda não está arquivado — a emissão
							fica bloqueada até o arquivamento.
						</p>
					) : null}
				</div>

				<DialogFooter className="gap-2">
					<DialogClose asChild>
						<Button variant="ghost">Fechar</Button>
					</DialogClose>
					{archived === false && !atPreferences ? (
						<Button asChild variant="outline">
							<Link href="/dashboard/settings/preferences">
								<Archive className="mr-2 h-4 w-4" />
								Arquivar evento
							</Link>
						</Button>
					) : null}
					{atCertificates ? null : (
						<Button asChild>
							<Link href="/dashboard/certificates">
								Ir para certificados
								<ArrowRight className="ml-2 h-4 w-4" />
							</Link>
						</Button>
					)}
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}
