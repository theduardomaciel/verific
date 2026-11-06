"use client";

import { useEffect, useId, useRef, useState } from "react";

import { Minus, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
	Popover,
	PopoverAnchor,
	PopoverContent,
} from "@/components/ui/popover";

import { cn } from "@/lib/utils";

export interface NumberFieldProps {
	value: number;
	onChange: (value: number) => void;
	id?: string;
	min?: number;
	max?: number;
	step?: number;
	/** Casas decimais para exibição/arredondamento. */
	decimals?: number;
	/** Sugestões exibidas ao focar o campo. */
	suggestions?: number[];
	className?: string;
	inputClassName?: string;
	ariaLabel?: string;
	disabled?: boolean;
}

function clamp(value: number, min?: number, max?: number): number {
	let next = value;
	if (min !== undefined) next = Math.max(min, next);
	if (max !== undefined) next = Math.min(max, next);
	return next;
}

function round(value: number, decimals: number): number {
	const factor = 10 ** decimals;
	return Math.round(value * factor) / factor;
}

function format(value: number, decimals: number): string {
	return String(round(value, decimals));
}

/**
 * Campo numérico com menos/mais, passo configurável e sugestões.
 * O texto pode ficar vazio durante a digitação (não força 0); o valor
 * numérico só é enviado quando é válido e é restaurado no blur se vazio.
 */
export function NumberField({
	value,
	onChange,
	id,
	min,
	max,
	step = 1,
	decimals = 0,
	suggestions,
	className,
	inputClassName,
	ariaLabel,
	disabled,
}: NumberFieldProps) {
	const generatedId = useId();
	const inputId = id ?? generatedId;
	const focusedRef = useRef(false);
	const inputRef = useRef<HTMLInputElement | null>(null);
	const [draft, setDraft] = useState(() => format(value, decimals));
	const [suggestionsOpen, setSuggestionsOpen] = useState(false);
	const [inputWidth, setInputWidth] = useState<number | undefined>();

	useEffect(() => {
		if (!focusedRef.current) setDraft(format(value, decimals));
	}, [value, decimals]);

	const emit = (next: number) => {
		const normalized = clamp(round(next, decimals), min, max);
		if (normalized !== value) onChange(normalized);
	};

	const handleChange = (raw: string) => {
		setDraft(raw);
		const parsed = Number(raw.replace(",", ".").trim());
		if (raw.trim() !== "" && Number.isFinite(parsed)) {
			emit(parsed);
		}
	};

	const restore = () => {
		const parsed = Number(draft.replace(",", ".").trim());
		if (draft.trim() === "" || !Number.isFinite(parsed)) {
			setDraft(format(value, decimals));
			return;
		}
		const normalized = clamp(round(parsed, decimals), min, max);
		setDraft(format(normalized, decimals));
		emit(normalized);
	};

	const nudge = (direction: 1 | -1) => {
		const units = value / step;
		const nextUnits =
			direction === 1
				? Math.floor(units + 1e-9) + 1
				: Math.ceil(units - 1e-9) - 1;
		const normalized = clamp(round(nextUnits * step, decimals), min, max);
		setDraft(format(normalized, decimals));
		emit(normalized);
	};

	const inputNode = (
		<input
			ref={inputRef}
			type="text"
			inputMode="decimal"
			id={inputId}
			value={draft}
			disabled={disabled}
			aria-label={ariaLabel}
			onFocus={(event) => {
				focusedRef.current = true;
				event.currentTarget.select();
				setInputWidth(event.currentTarget.offsetWidth);
				if (suggestions?.length) setSuggestionsOpen(true);
			}}
			onClick={(event) => {
				setInputWidth(event.currentTarget.offsetWidth);
				event.currentTarget.select();
			}}
			onChange={(event) => handleChange(event.target.value)}
			onBlur={() => {
				focusedRef.current = false;
				restore();
			}}
			onKeyDown={(event) => {
				if (event.key === "Enter") {
					event.currentTarget.blur();
				} else if (event.key === "ArrowUp") {
					event.preventDefault();
					nudge(1);
				} else if (event.key === "ArrowDown") {
					event.preventDefault();
					nudge(-1);
				}
			}}
			className={cn(
				"border-input bg-background h-9 w-full min-w-0 rounded-md border px-2 text-center text-sm tabular-nums outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]",
				inputClassName,
			)}
		/>
	);

	return (
		<div
			className={cn("flex items-stretch gap-1", className)}
			onPointerDown={(event) => {
				if (event.target === event.currentTarget) {
					event.preventDefault();
					inputRef.current?.focus();
					inputRef.current?.select();
				}
			}}
		>
			<Button
				type="button"
				variant="outline"
				size="icon"
				className="size-9 shrink-0"
				aria-label={`Diminuir${ariaLabel ? ` ${ariaLabel}` : ""}`}
				disabled={disabled || (min !== undefined && value <= min)}
				onClick={() => nudge(-1)}
			>
				<Minus className="size-4" />
			</Button>
			{suggestions?.length ? (
				<Popover
					open={suggestionsOpen}
					onOpenChange={setSuggestionsOpen}
				>
					<PopoverAnchor asChild>{inputNode}</PopoverAnchor>
					<PopoverContent
						className="p-1"
						align="start"
						style={{
							width: inputWidth ? `${inputWidth}px` : undefined,
						}}
						onOpenAutoFocus={(event) => event.preventDefault()}
					>
						<div className="flex max-h-60 flex-col gap-1 overflow-y-auto">
							{suggestions.map((suggestion) => {
								const normalized = clamp(
									round(suggestion, decimals),
									min,
									max,
								);
								return (
									<Button
										key={suggestion}
										type="button"
										size="sm"
										variant={
											normalized === value
												? "secondary"
												: "ghost"
										}
										className="h-8 w-full justify-start px-2 tabular-nums"
										onClick={() => {
											setDraft(
												format(normalized, decimals),
											);
											emit(normalized);
											setSuggestionsOpen(false);
										}}
									>
										{format(suggestion, decimals)}
									</Button>
								);
							})}
						</div>
					</PopoverContent>
				</Popover>
			) : (
				inputNode
			)}
			<Button
				type="button"
				variant="outline"
				size="icon"
				className="size-9 shrink-0"
				aria-label={`Aumentar${ariaLabel ? ` ${ariaLabel}` : ""}`}
				disabled={disabled || (max !== undefined && value >= max)}
				onClick={() => nudge(1)}
			>
				<Plus className="size-4" />
			</Button>
		</div>
	);
}
