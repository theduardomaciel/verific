"use client";

import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

export interface PlaceholderOption {
	/** Chave sem `{{ }}`, ex.: `participant_name` ou `form:curso`. */
	key: string;
	label: string;
}

export interface SuggestionMatch {
	query: string;
	trigger: "/" | "{{";
}

/**
 * Detecta o gatilho de autocomplete antes do caret.
 * `/` só vale no começo ou depois de espaço; `{{` vale em qualquer posição.
 */
export function findSuggestionMatch(before: string): SuggestionMatch | null {
	const braces = /\{\{([a-z0-9_:]*)$/i.exec(before);
	if (braces) {
		return { query: (braces[1] ?? "").toLowerCase(), trigger: "{{" };
	}
	const slash = /(?:^|\s)\/([a-z0-9_:]*)$/i.exec(before);
	if (slash) {
		return { query: (slash[1] ?? "").toLowerCase(), trigger: "/" };
	}
	return null;
}

export function filterPlaceholders(
	placeholders: readonly PlaceholderOption[],
	query: string,
	limit = Number.POSITIVE_INFINITY,
): PlaceholderOption[] {
	const normalized = query.toLowerCase();
	return placeholders
		.filter(
			(item) =>
				!normalized ||
				item.key.toLowerCase().includes(normalized) ||
				item.label.toLowerCase().includes(normalized),
		)
		.slice(0, limit);
}

/** Lista de sugestões compartilhada pelo editor lateral e pelo inline. */
export function PlaceholderSuggestions({
	items,
	index,
	onChoose,
	className,
}: {
	items: readonly PlaceholderOption[];
	index: number;
	onChoose: (key: string) => void;
	className?: string;
}) {
	const listRef = useRef<HTMLDivElement | null>(null);

	useEffect(() => {
		listRef.current
			?.querySelector<HTMLElement>(`[data-suggestion-index="${index}"]`)
			?.scrollIntoView({ block: "nearest" });
	}, [index]);

	return (
		<div
			ref={listRef}
			data-field-suggestions
			className={cn(
				"bg-popover max-h-[min(24rem,50vh)] overflow-auto rounded-md border shadow-md",
				className,
			)}
			role="listbox"
			aria-label="Campos disponíveis"
		>
			<div className="text-muted-foreground border-b px-3 py-1.5 text-xs">
				Campos ({items.length}) — digite para filtrar
			</div>
			{items.map((item, itemIndex) => (
				<button
					key={item.key}
					type="button"
					data-suggestion-index={itemIndex}
					role="option"
					aria-selected={itemIndex === index}
					className={cn(
						"flex w-full items-center justify-between gap-3 px-3 py-1.5 text-left text-sm",
						itemIndex === index &&
							"bg-accent text-accent-foreground",
					)}
					onMouseDown={(event) => event.preventDefault()}
					onClick={() => onChoose(item.key)}
				>
					<span className="font-mono text-xs">
						{"{{"}
						{item.key}
						{"}}"}
					</span>
					<span className="text-muted-foreground truncate text-xs">
						{item.label}
					</span>
				</button>
			))}
		</div>
	);
}
