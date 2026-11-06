"use client";

import { useEffect, useMemo, useRef } from "react";

import { cn } from "@/lib/utils";

export interface PlaceholderOption {
	/** Chave sem `{{ }}`, ex.: `participant_name` ou `form:curso`. */
	key: string;
	label: string;
	/** Categoria exibida no autocomplete (ex.: `Evento`). */
	group?: string;
}

interface GroupedPlaceholders {
	group: string | null;
	items: { option: PlaceholderOption; index: number }[];
}

/** Agrupa preservando a ordem em que cada categoria aparece na lista. */
export function groupPlaceholders(
	items: readonly PlaceholderOption[],
): GroupedPlaceholders[] {
	const groups: GroupedPlaceholders[] = [];
	const buckets = new Map<string | null, GroupedPlaceholders>();
	items.forEach((option, index) => {
		const group = option.group ?? null;
		let bucket = buckets.get(group);
		if (!bucket) {
			bucket = { group, items: [] };
			buckets.set(group, bucket);
			groups.push(bucket);
		}
		bucket.items.push({ option, index });
	});
	return groups;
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
	const groups = useMemo(() => groupPlaceholders(items), [items]);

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
			{groups.map((group) => (
				<div
					key={group.group ?? "__ungrouped"}
					role={group.group ? "group" : undefined}
					aria-label={group.group ?? undefined}
				>
					{group.group ? (
						<div
							aria-hidden
							className="bg-muted/50 text-muted-foreground border-b px-3 py-1 text-xs font-medium"
						>
							{group.group}
						</div>
					) : null}
					{group.items.map(({ option, index: itemIndex }) => (
						<button
							key={option.key}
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
							onClick={() => onChoose(option.key)}
						>
							<span className="font-mono text-xs">
								{"{{"}
								{option.key}
								{"}}"}
							</span>
							<span className="text-muted-foreground truncate text-xs">
								{option.label}
							</span>
						</button>
					))}
				</div>
			))}
		</div>
	);
}
