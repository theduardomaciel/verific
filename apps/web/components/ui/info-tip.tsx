"use client";

import { useState } from "react";

import { Info } from "lucide-react";

import {
	Popover,
	PopoverAnchor,
	PopoverContent,
} from "@/components/ui/popover";

import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";

/** Ícone de ajuda para colocar ao lado do rótulo de um campo. */
export function InfoTip({
	text,
	label = "Mais informações",
	className,
}: {
	text: string;
	label?: string;
	className?: string;
}) {
	const [open, setOpen] = useState(false);
	const isDesktop = useMediaQuery("(min-width: 768px)");
	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverAnchor asChild>
				<button
					type="button"
					aria-label={label}
					className={cn(
						"text-muted-foreground hover:text-foreground focus-visible:ring-ring/50 inline-flex size-4 shrink-0 items-center justify-center rounded-full outline-none focus-visible:ring-2",
						className,
					)}
					onMouseEnter={isDesktop ? () => setOpen(true) : undefined}
					onMouseLeave={isDesktop ? () => setOpen(false) : undefined}
					onClick={(event) => {
						event.preventDefault();
						event.stopPropagation();
						setOpen((current) => !current);
					}}
				>
					<Info className="size-3.5" aria-hidden />
				</button>
			</PopoverAnchor>
			<PopoverContent
				side="top"
				align="start"
				sideOffset={6}
				className="w-64 p-2 text-xs leading-relaxed"
				onOpenAutoFocus={(event) => event.preventDefault()}
			>
				{text}
			</PopoverContent>
		</Popover>
	);
}
