"use client";

import { useId, useRef, useState } from "react";
import type { ChangeEvent, DragEvent, KeyboardEvent, ReactNode } from "react";

import {
	AlertCircle,
	AlertTriangle,
	ExternalLink,
	File as FileIcon,
	ImagePlus,
	Loader2,
	RefreshCw,
	Trash2,
	UploadCloud,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";

import { validateFile } from "@/lib/uploads/file-validation";
import { cn } from "@/lib/utils";

export interface FileUploadValue {
	/** Nome exibido (arquivo ou rótulo do slot). */
	name: string;
	/** Linha secundária: formato · dimensões · tamanho. */
	meta?: ReactNode;
	/** URL aberta pelo botão "Ver". */
	href?: string;
	/** Prévia grande (variante `large`). */
	preview?: ReactNode;
	/** Miniatura (variante `compact`). */
	thumbnail?: ReactNode;
	/** Selo curto ao lado do nome (qualidade, resolução...). */
	badge?: ReactNode;
}

export interface FileUploadProps {
	value: FileUploadValue | null;
	accept: string;
	maxBytes?: number;
	/** Linha técnica exibida no estado vazio. */
	description?: ReactNode;
	/** Observação extra exibida abaixo da linha técnica. */
	note?: ReactNode;
	emptyTitle?: string;
	/** Id do rótulo visível do campo: nome acessível do seletor vazio. */
	ariaLabelledBy?: string;
	disabled?: boolean;
	busy?: boolean;
	busyLabel?: string;
	/** Progresso de upload (0–100); `null` = indeterminado. */
	progress?: number | null;
	error?: string | null;
	/** Aviso não bloqueante (ex.: arquivo reduzido para caber no limite). */
	warning?: string | null;
	variant?: "compact" | "large";
	shape?: "rect" | "circle";
	/** Classe de proporção da área grande, ex.: `aspect-video max-h-48`. */
	aspectClassName?: string;
	viewLabel?: string;
	replaceLabel?: string;
	removeLabel?: string;
	onFiles: (files: File[]) => void;
	onRemove?: () => void;
	onCancel?: () => void;
	onError?: (message: string) => void;
	className?: string;
}

/**
 * Campo de upload único, com arrastar-e-soltar, validação, progresso e
 * ações de trocar/remover. A variante `compact` mostra uma linha de arquivo
 * (artes de impressão); a `large` mantém a prévia visual (logos, foto).
 */
export function FileUpload({
	value,
	accept,
	maxBytes,
	description,
	note,
	emptyTitle,
	ariaLabelledBy,
	disabled = false,
	busy = false,
	busyLabel,
	progress = null,
	error,
	warning,
	variant = "compact",
	shape = "rect",
	aspectClassName,
	viewLabel,
	replaceLabel,
	removeLabel,
	onFiles,
	onRemove,
	onCancel,
	onError,
	className,
}: FileUploadProps) {
	const inputRef = useRef<HTMLInputElement>(null);
	const dragDepth = useRef(0);
	const [dragging, setDragging] = useState(false);
	const reactId = useId();
	const hintId = `${reactId}-hint`;
	const errorId = `${reactId}-error`;

	const isLarge = variant === "large";
	const disabledNow = disabled || busy;

	/**
	 * Arrastar qualquer coisa que não seja arquivo — a própria prévia, texto,
	 * um link — não é um envio: sem isso o campo acende durante o arraste e o
	 * drop não faz nada.
	 */
	function carriesFiles(event: DragEvent<HTMLDivElement>) {
		return Array.from(event.dataTransfer.types).includes("Files");
	}

	function openPicker() {
		if (disabledNow) return;
		inputRef.current?.click();
	}

	function handleFiles(files: File[]) {
		if (files.length > 1) {
			onError?.("Envie um arquivo por vez.");
			return;
		}
		const file = files[0];
		if (!file) return;
		const problem = validateFile(file, { accept, maxBytes });
		if (problem) {
			onError?.(problem);
			return;
		}
		onFiles([file]);
	}

	function handleInputChange(event: ChangeEvent<HTMLInputElement>) {
		const files = event.target.files;
		if (files?.length) handleFiles(Array.from(files));
		event.target.value = "";
	}

	function handleDragEnter(event: DragEvent<HTMLDivElement>) {
		if (disabledNow) return;
		event.preventDefault();
		if (!carriesFiles(event)) return;
		dragDepth.current += 1;
		setDragging(true);
	}

	function handleDragOver(event: DragEvent<HTMLDivElement>) {
		if (disabledNow) return;
		event.preventDefault();
		if (!carriesFiles(event)) return;
		event.dataTransfer.dropEffect = "copy";
	}

	function handleDragLeave(event: DragEvent<HTMLDivElement>) {
		event.preventDefault();
		dragDepth.current = Math.max(0, dragDepth.current - 1);
		if (dragDepth.current === 0) setDragging(false);
	}

	function handleDrop(event: DragEvent<HTMLDivElement>) {
		event.preventDefault();
		dragDepth.current = 0;
		setDragging(false);
		if (disabledNow) return;
		const files = Array.from(event.dataTransfer.files);
		if (files.length > 0) handleFiles(files);
	}

	const describedBy =
		[description || note ? hintId : null, error ? errorId : null]
			.filter(Boolean)
			.join(" ") || undefined;

	const hint =
		description || note ? (
			<div id={hintId} className="flex flex-col gap-0.5">
				{description ? (
					<p className="text-muted-foreground text-xs leading-relaxed">
						{description}
					</p>
				) : null}
				{note ? (
					<p className="text-muted-foreground text-xs leading-relaxed">
						{note}
					</p>
				) : null}
			</div>
		) : null;

	const showHintInside = !(isLarge && shape === "circle");

	function renderBusy() {
		return (
			<>
				<Loader2 className="text-muted-foreground size-5 animate-spin" />
				<p className="text-sm font-medium">
					{busyLabel ?? "Enviando…"}
					{progress != null ? ` ${progress}%` : ""}
				</p>
				{progress != null ? (
					<Progress value={progress} className="mt-1 h-1.5 w-40" />
				) : null}
				{onCancel ? (
					<Button
						type="button"
						variant="ghost"
						size="sm"
						onClick={(event) => {
							event.stopPropagation();
							onCancel();
						}}
					>
						Cancelar
					</Button>
				) : null}
			</>
		);
	}

	function renderWarning(inRow = false) {
		if (!warning) return null;
		return (
			<p
				role="status"
				className={cn(
					"text-amber-600 dark:text-amber-400 flex items-start gap-1 text-xs",
					inRow && "basis-full",
				)}
			>
				<AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
				<span>{warning}</span>
			</p>
		);
	}

	if (!value) {
		return (
			<div
				className={cn("flex flex-col gap-2", className)}
				onDragEnter={handleDragEnter}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDrop={handleDrop}
			>
				<div
					role={busy ? undefined : "button"}
					tabIndex={disabledNow ? -1 : 0}
					aria-label={
						ariaLabelledBy
							? undefined
							: (emptyTitle ?? "Enviar arquivo")
					}
					aria-labelledby={ariaLabelledBy}
					aria-describedby={describedBy}
					aria-disabled={disabledNow}
					aria-busy={busy}
					onClick={openPicker}
					onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
						if (busy) return;
						if (event.key === "Enter" || event.key === " ") {
							event.preventDefault();
							openPicker();
						}
					}}
					className={cn(
						"flex w-full cursor-pointer flex-col items-center justify-center gap-1.5 border border-dashed p-4 text-center outline-none transition-colors",
						"focus-visible:ring-ring/50 focus-visible:ring-[3px]",
						shape === "circle" ? "rounded-full" : "rounded-xl",
						isLarge ? aspectClassName : "min-h-24",
						dragging
							? "border-primary bg-accent/40"
							: "border-border bg-muted/30 hover:border-primary/50 hover:bg-muted/50",
						disabledNow && "cursor-default opacity-60",
					)}
				>
					{busy ? (
						renderBusy()
					) : (
						<>
							<span className="bg-background flex size-9 items-center justify-center rounded-full border shadow-xs">
								<UploadCloud className="text-muted-foreground size-4" />
							</span>
							<p className="text-sm font-medium">
								{emptyTitle ??
									"Arraste e solte ou escolha um arquivo"}
							</p>
							{showHintInside ? hint : null}
						</>
					)}
				</div>
				{!showHintInside ? (
					<div className="flex flex-col items-center gap-1 text-center">
						{!busy ? hint : null}
					</div>
				) : null}
				{error ? (
					<p
						id={errorId}
						role="alert"
						className="text-destructive flex items-center gap-1 text-xs"
					>
						<AlertCircle className="size-3.5" />
						{error}
					</p>
				) : null}
				{renderWarning()}
				<input
					ref={inputRef}
					type="file"
					accept={accept}
					disabled={disabledNow}
					className="hidden"
					tabIndex={-1}
					onChange={handleInputChange}
				/>
			</div>
		);
	}

	if (isLarge) {
		return (
			<div
				className={cn(
					"flex flex-col gap-2",
					disabled && "opacity-60",
					className,
				)}
				onDragEnter={handleDragEnter}
				onDragOver={handleDragOver}
				onDragLeave={handleDragLeave}
				onDrop={handleDrop}
			>
				<div
					className={cn(
						"bg-muted relative w-full overflow-hidden border transition-shadow",
						shape === "circle" ? "rounded-full" : "rounded-xl",
						aspectClassName,
						dragging && "ring-primary/40 ring-2",
					)}
				>
					{value.preview}
					{busy ? (
						<div className="bg-background/75 absolute inset-0 flex flex-col items-center justify-center gap-1.5 p-4">
							{renderBusy()}
						</div>
					) : null}
					{dragging ? (
						<div className="bg-background/80 absolute inset-0 flex items-center justify-center">
							<p className="text-primary text-sm font-medium">
								Solte para enviar
							</p>
						</div>
					) : null}
				</div>
				<div className="flex flex-wrap items-center gap-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						disabled={disabledNow}
						onClick={openPicker}
					>
						{busy ? (
							<Loader2 className="animate-spin" />
						) : (
							<ImagePlus />
						)}
						{busy
							? (busyLabel ?? "Enviando…")
							: (replaceLabel ?? "Trocar imagem")}
					</Button>
					{onRemove ? (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							disabled={disabledNow}
							onClick={onRemove}
							className="text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
						>
							<Trash2 />
							{removeLabel ?? "Remover"}
						</Button>
					) : null}
					{value.meta ? (
						<span className="text-muted-foreground text-xs">
							{value.meta}
						</span>
					) : null}
				</div>
				{error ? (
					<p
						id={errorId}
						role="alert"
						className="text-destructive flex items-center gap-1 text-xs"
					>
						<AlertCircle className="size-3.5" />
						{error}
					</p>
				) : null}
				{renderWarning()}
				<input
					ref={inputRef}
					type="file"
					accept={accept}
					disabled={disabledNow}
					className="hidden"
					tabIndex={-1}
					onChange={handleInputChange}
				/>
			</div>
		);
	}

	return (
		<div
			className={cn(
				"flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border bg-card p-2.5",
				dragging && "border-primary bg-accent/30",
				disabled && "opacity-60",
				className,
			)}
			onDragEnter={handleDragEnter}
			onDragOver={handleDragOver}
			onDragLeave={handleDragLeave}
			onDrop={handleDrop}
		>
			<div className="bg-muted flex h-12 w-14 shrink-0 items-center justify-center overflow-hidden rounded-md border">
				{value.thumbnail ?? (
					<FileIcon className="text-muted-foreground size-5" />
				)}
			</div>
			<div className="min-w-0 flex-1">
				<div className="flex flex-wrap items-center gap-2">
					<p className="truncate text-sm font-medium">{value.name}</p>
					{value.badge}
				</div>
				{busy ? (
					<div className="mt-1 flex items-center gap-2">
						{progress != null ? (
							<Progress
								value={progress}
								className="h-1.5 max-w-40"
							/>
						) : (
							<Loader2 className="text-muted-foreground size-3.5 animate-spin" />
						)}
						<span className="text-muted-foreground shrink-0 text-xs">
							{progress != null
								? `${progress}%`
								: (busyLabel ?? "Enviando…")}
						</span>
					</div>
				) : value.meta ? (
					<p className="text-muted-foreground truncate text-xs">
						{value.meta}
					</p>
				) : null}
			</div>
			<div className="flex shrink-0 flex-wrap items-center justify-end gap-1">
				{busy ? (
					onCancel ? (
						<Button
							type="button"
							variant="ghost"
							size="sm"
							onClick={onCancel}
						>
							Cancelar
						</Button>
					) : null
				) : (
					<>
						{value.href ? (
							<Button
								asChild
								variant="ghost"
								size="sm"
								title={viewLabel ?? "Ver"}
							>
								<a
									href={value.href}
									target="_blank"
									rel="noreferrer"
								>
									<ExternalLink />
									{viewLabel ?? "Ver"}
								</a>
							</Button>
						) : null}
						<Button
							type="button"
							variant="outline"
							size="sm"
							disabled={disabledNow}
							onClick={openPicker}
						>
							<RefreshCw />
							{replaceLabel ?? "Substituir"}
						</Button>
						{onRemove ? (
							<Button
								type="button"
								variant="ghost"
								size="sm"
								disabled={disabledNow}
								onClick={onRemove}
								title={removeLabel ?? "Remover"}
								className="text-destructive hover:bg-destructive/10 hover:text-destructive dark:hover:bg-destructive/20"
							>
								<Trash2 />
								{removeLabel ?? "Remover"}
							</Button>
						) : null}
					</>
				)}
			</div>
			{error ? (
				<p
					id={errorId}
					role="alert"
					className="text-destructive flex basis-full items-center gap-1 text-xs"
				>
					<AlertCircle className="size-3.5" />
					{error}
				</p>
			) : null}
			{renderWarning(true)}
			<input
				ref={inputRef}
				type="file"
				accept={accept}
				disabled={disabledNow}
				className="hidden"
				tabIndex={-1}
				onChange={handleInputChange}
			/>
		</div>
	);
}
