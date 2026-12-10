"use client";

import { useEffect, useMemo, useState } from "react";

import { useVirtualizer } from "@tanstack/react-virtual";
import { Check, ChevronsUpDown } from "lucide-react";

import { FONT_CATEGORIES } from "@verific/fonts";
import type { FontCatalogEntry, FontCategory } from "@verific/fonts";
import { getCatalog } from "@verific/fonts/catalog";

import { Button } from "@/components/ui/button";
import {
	Command,
	CommandEmpty,
	CommandInput,
	CommandItem,
} from "@/components/ui/command";
import {
	Popover,
	PopoverContent,
	PopoverTrigger,
} from "@/components/ui/popover";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";

import {
	ensurePreviewStylesheet,
	fontStack,
	useFontFaceStatus,
} from "@/app/dashboard/settings/theme/font-loading";
import {
	filterFontCatalog,
	pushRecentFont,
	readRecentFonts,
} from "@/app/dashboard/settings/theme/font-picker-utils";
import { cn } from "@/lib/utils";

const CATEGORY_LABELS: Record<FontCategory, string> = {
	"sans-serif": "Sem serifa",
	serif: "Serifada",
	display: "Display",
	handwriting: "Manuscrita",
	monospace: "Monoespaçada",
};

/** Altura fixa da linha p/ a matemática do virtualizador. */
const ROW_HEIGHT = 56;

export interface FontFamilyPickerProps {
	value: string;
	onChange: (entry: FontCatalogEntry) => void;
	className?: string;
	disabled?: boolean;
}

function FontRow({ entry }: { entry: FontCatalogEntry }) {
	useEffect(() => {
		ensurePreviewStylesheet(entry.family);
	}, [entry.family]);
	const status = useFontFaceStatus(entry.family);
	return (
		<span className="flex min-w-0 flex-1 flex-col gap-0.5">
			<span
				className={cn(
					"truncate text-[15px] leading-5",
					status === "loading" && "opacity-70",
				)}
				style={{ fontFamily: fontStack(entry.family, entry.category) }}
				title={entry.family}
			>
				{entry.family}
			</span>
			<span className="text-muted-foreground truncate text-xs">
				{CATEGORY_LABELS[entry.category]} · {entry.weights.length} pesos
			</span>
		</span>
	);
}

/**
 * Seletor de família de fonte reutilizável (catálogo Google Fonts).
 * Só devolve a entrada selecionada; pesos/itálico/escala ficam com quem usa.
 */
export function FontFamilyPicker({
	value,
	onChange,
	className,
	disabled,
}: FontFamilyPickerProps) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [category, setCategory] = useState<FontCategory | "all">("all");
	const catalog = useMemo<FontCatalogEntry[]>(() => [...getCatalog()], []);
	const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
	const [activeValue, setActiveValue] = useState("");
	const [recents, setRecents] = useState<string[]>([]);

	useEffect(() => {
		if (open) setRecents(readRecentFonts());
	}, [open]);

	useEffect(() => {
		try {
			ensurePreviewStylesheet(value);
		} catch {
			// Nome fora do padrão: o canvas usa o fallback.
		}
	}, [value]);

	const visibleEntries = useMemo(
		() =>
			filterFontCatalog(catalog, {
				query,
				category,
				subset: "all",
				sort: "popularity",
			}),
		[catalog, query, category],
	);

	const recentEntries = useMemo(() => {
		if (query.trim() !== "") return [];
		const byFamily = new Map(catalog.map((entry) => [entry.family, entry]));
		return recents
			.map((family) => byFamily.get(family))
			.filter((entry): entry is FontCatalogEntry => entry !== undefined)
			.slice(0, 5);
	}, [catalog, query, recents]);

	// oxlint-disable-next-line react/incompatible-library -- uso confinado à virtualização; bailout aceito, sem quebra.
	const rowVirtualizer = useVirtualizer({
		count: visibleEntries.length,
		getScrollElement: () => scrollEl,
		estimateSize: () => ROW_HEIGHT,
		overscan: 8,
	});

	useEffect(() => {
		setActiveValue("");
		if (typeof scrollEl?.scrollTo === "function") {
			scrollEl.scrollTo({ top: 0 });
		}
	}, [query, category, scrollEl]);

	function selectEntry(entry: FontCatalogEntry) {
		onChange(entry);
		setRecents(pushRecentFont(entry.family));
		setOpen(false);
		setQuery("");
	}

	const virtualRows = rowVirtualizer.getVirtualItems();

	return (
		<Popover open={open} onOpenChange={setOpen}>
			<PopoverTrigger asChild>
				<Button
					variant="outline"
					type="button"
					disabled={disabled}
					aria-expanded={open}
					aria-label={`Fonte: ${value}. Abrir catálogo de fontes`}
					className={cn(
						"w-full justify-between font-normal",
						className,
					)}
				>
					<span
						className="truncate"
						style={{ fontFamily: fontStack(value) }}
					>
						{value}
					</span>
					<ChevronsUpDown className="ml-2 size-4 shrink-0 opacity-50" />
				</Button>
			</PopoverTrigger>
			<PopoverContent
				className="w-[min(420px,calc(100vw-2rem))] p-0"
				align="start"
			>
				<Command
					shouldFilter={false}
					value={activeValue}
					onValueChange={setActiveValue}
					aria-label="Catálogo de fontes"
				>
					<div className="border-b p-2">
						<CommandInput
							placeholder="Pesquisar fonte..."
							aria-label="Pesquisar fonte"
							value={query}
							onValueChange={setQuery}
						/>
						<Select
							value={category}
							onValueChange={(next) =>
								setCategory(next as FontCategory | "all")
							}
						>
							<SelectTrigger
								size="sm"
								className="mt-2 w-auto"
								aria-label="Filtrar por categoria"
							>
								<SelectValue placeholder="Categoria" />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="all">Todas</SelectItem>
								{FONT_CATEGORIES.map((item) => (
									<SelectItem key={item} value={item}>
										{CATEGORY_LABELS[item]}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
						{recentEntries.length > 0 ? (
							<div className="mt-2 flex flex-wrap items-center gap-1.5">
								<span className="text-muted-foreground text-xs">
									Recentes:
								</span>
								{recentEntries.map((entry) => (
									<button
										key={entry.family}
										type="button"
										className="bg-secondary text-secondary-foreground rounded-md px-2 py-0.5 text-xs"
										onClick={() => selectEntry(entry)}
									>
										{entry.family}
									</button>
								))}
							</div>
						) : null}
					</div>

					<div
						ref={setScrollEl}
						className="max-h-[300px] overflow-x-hidden overflow-y-auto"
					>
						<CommandEmpty>Nenhuma fonte encontrada.</CommandEmpty>
						{virtualRows.length > 0 ? (
							<div
								style={{
									height: rowVirtualizer.getTotalSize(),
									position: "relative",
									width: "100%",
								}}
							>
								{virtualRows.map((virtualRow) => {
									const entry =
										visibleEntries[virtualRow.index]!;
									const selected = value === entry.family;
									return (
										<div
											key={entry.family}
											style={{
												position: "absolute",
												top: 0,
												left: 0,
												width: "100%",
												height: `${virtualRow.size}px`,
												transform: `translateY(${virtualRow.start}px)`,
											}}
										>
											<CommandItem
												value={entry.family}
												onSelect={() =>
													selectEntry(entry)
												}
												className="h-14 items-center gap-2 py-2"
											>
												<Check
													className={cn(
														"size-4 shrink-0",
														selected
															? "opacity-100"
															: "opacity-0",
													)}
												/>
												<FontRow entry={entry} />
											</CommandItem>
										</div>
									);
								})}
							</div>
						) : (
							<div className="text-muted-foreground p-4 text-sm">
								Nenhuma fonte encontrada.
							</div>
						)}
					</div>
				</Command>
			</PopoverContent>
		</Popover>
	);
}
