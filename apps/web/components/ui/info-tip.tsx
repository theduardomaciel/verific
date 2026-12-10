"use client";

import { Info, InfoIcon, XIcon } from "lucide-react";

import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
} from "@/components/ui/dialog";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@/components/ui/tooltip";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

/**
 * Ícone de ajuda ao lado do rótulo de um campo.
 * Desktop: tooltip no hover/focus. Mobile: diálogo simples ao tocar.
 */
export function InfoTip({
	text,
	label,
	className,
}: {
	text: string;
	label?: string;
	className?: string;
}) {
	const isDesktop = useMediaQuery("(min-width: 768px)");

	const trigger = (
		<button
			type="button"
			aria-label={label}
			className={cn(
				"text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-4 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2",
				className,
			)}
		>
			<Info className="size-3.5" aria-hidden />
		</button>
	);

	if (isDesktop) {
		return (
			<Tooltip>
				<TooltipTrigger asChild>{trigger}</TooltipTrigger>
				<TooltipContent
					side="top"
					align="start"
					className="max-w-64 text-xs leading-relaxed"
				>
					{text}
				</TooltipContent>
			</Tooltip>
		);
	}

	return (
		<Dialog>
			<DialogTrigger asChild>{trigger}</DialogTrigger>
			<DialogContent className="gap-3 p-6 sm:max-w-md">
				<DialogHeader className="flex-rowitems-center flex w-full flex-row justify-between">
					{label ? (
						<>
							<DialogTitle className="text-lg">
								{label}
							</DialogTitle>
							<DialogClose>
								<XIcon size={14} />
							</DialogClose>
						</>
					) : (
						<InfoIcon size={16} />
					)}
				</DialogHeader>
				<DialogDescription className="text-sm leading-relaxed">
					{text}
				</DialogDescription>
			</DialogContent>
		</Dialog>
	);
}
