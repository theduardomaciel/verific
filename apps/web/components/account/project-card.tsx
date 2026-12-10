"use client";

import Image from "next/image";

import { ArrowRight, Ticket } from "lucide-react";

import type { RouterOutput } from "@verific/api";
import { eventTimeZone, formatInstant } from "@verific/drizzle/time";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

import { updateProjectCookies } from "@/app/actions";
import { cn } from "@/lib/utils";

interface EventCardProps {
	project: RouterOutput["getProjects"]["owned"][0];
}

export function AccountEventCard({ project }: EventCardProps) {
	// `||` (não `??`): colunas de imagem podem guardar `""`, e um `src=""`
	// faz o navegador baixar a própria página como se fosse a imagem.
	const coverUrl = project.coverUrl || project.thumbnailUrl;

	return (
		<button
			type="button"
			onClick={() => void updateProjectCookies(project.id)}
			className="bg-card border-border hover:bg-foreground/5 relative flex w-full cursor-pointer items-center justify-between overflow-hidden rounded-lg border p-4 transition-colors"
		>
			{coverUrl && (
				<Image
					src={coverUrl}
					alt=""
					className="object-cover opacity-5"
					fill
					sizes="(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw"
				/>
			)}
			<div className="flex items-center gap-6">
				<Avatar
					className={cn(
						"bg-border flex h-11 w-11 items-center justify-center rounded-md px-2",
						{
							"w-32": project.largeLogoUrl,
						},
					)}
				>
					<AvatarImage
						className="object-contain"
						src={
							project.largeLogoUrl || project.logoUrl || undefined
						}
						alt={project.name}
					/>
					<AvatarFallback className="bg-transparent">
						<Ticket className="text-foreground h-5 w-5" />
					</AvatarFallback>
				</Avatar>
				<div className="flex flex-col items-start gap-0.5">
					<h3 className="text-foreground text-left font-semibold">
						{project.name}
					</h3>
					<p className="text-foreground text-sm">
						Criado em{" "}
						{formatInstant(
							project.createdAt,
							eventTimeZone(project),
							{
								day: "2-digit",
								month: "2-digit",
								year: "numeric",
							},
						)}
					</p>
				</div>
			</div>
			<ArrowRight className="text-foreground h-5 w-5" />
		</button>
	);
}
