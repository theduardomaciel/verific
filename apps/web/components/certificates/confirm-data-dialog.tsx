"use client";

import { useMemo, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { ShieldCheck } from "lucide-react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";

import type { SectionForVisibility } from "@verific/api/schemas";
import {
	buildAnswersSchema,
	filterVisibleFields,
	getVisibleSectionIds,
} from "@verific/api/schemas";

import { Button } from "@/components/ui/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { Form } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

import { DynamicField } from "@/components/forms/dynamic/DynamicField";

import { groupFieldsBySection } from "@/lib/forms/layout";
import { trpc } from "@/lib/trpc/react";

/**
 * Conferência dos dados que vão para o certificado.
 *
 * Aparece antes de emitir: o titular vê o nome e o formulário de inscrição como
 * serão impressos, corrige o que estiver errado e preenche o que a organização
 * criou depois da inscrição. Perguntas sem resposta entram como preenchíveis
 * mesmo sem `editableAfterSignup` — é o caso do campo novo obrigatório, que
 * travaria a emissão de todo mundo se não pudesse ser respondido aqui.
 */

function formatValue(value: unknown): string {
	if (value === null || value === undefined) return "—";
	if (typeof value === "boolean") return value ? "Sim" : "Não";
	if (Array.isArray(value)) {
		const items = value.map((item) => formatValue(item)).filter(Boolean);
		return items.length > 0 ? items.join(", ") : "—";
	}
	if (typeof value === "object") {
		const record = value as Record<string, unknown>;
		if (typeof record["label"] === "string") return record["label"];
		if (typeof record["value"] === "string") return record["value"];
		const items = Object.values(record).map(formatValue).filter(Boolean);
		return items.length > 0 ? items.join(", ") : "—";
	}
	if (typeof value === "string") {
		const text = value.trim();
		return text.length > 0 ? text : "—";
	}
	if (typeof value === "number") return String(value);
	return "—";
}

interface ConfirmDataDialogProps {
	projectId: string;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** Depois de salvar: a página revalida a oferta de emissão. */
	onConfirmed?: () => void;
}

export function ConfirmDataDialog({
	projectId,
	open,
	onOpenChange,
	onConfirmed,
}: ConfirmDataDialogProps) {
	const utils = trpc.useUtils();
	const data = trpc.getMyCertificateData.useQuery(
		{ projectId },
		{ enabled: open, refetchOnWindowFocus: false, retry: false },
	);
	// `null` enquanto o titular não mexeu no campo: o valor vem da inscrição.
	const [editedName, setEditedName] = useState<string | null>(null);

	const fields = useMemo(() => data.data?.fields ?? [], [data.data]);
	const sections = useMemo(() => data.data?.sections ?? [], [data.data]);

	const fillableFields = useMemo(
		() => fields.filter((field) => field.fillable),
		[fields],
	);
	// Já respondido e fora do alcance do titular: mostrado, não editável.
	const lockedFields = useMemo(
		() =>
			fields.filter(
				(field) =>
					!field.fillable &&
					field.isVisible &&
					field.value !== null &&
					field.value !== "",
			),
		[fields],
	);

	const ruleFields = useMemo(
		() => fields.map((field) => ({ id: field.id, key: field.key })),
		[fields],
	);

	const fieldsForValidation = useMemo(
		() =>
			fillableFields.map((field) => ({
				id: field.id,
				sectionId: field.sectionId,
				key: field.key,
				label: field.label,
				type: field.type,
				required: field.required,
				options: field.options,
				allowOther: field.allowOther,
				validation: field.validation,
				isVisible: field.isVisible,
				isActive: field.isActive,
			})),
		[fillableFields],
	);

	const sectionsForVisibility = useMemo(
		() =>
			sections.map((section) => ({
				id: section.id,
				visibilityRule: (section.visibilityRule ??
					null) as SectionForVisibility["visibilityRule"],
			})),
		[sections],
	);

	const defaultValues = useMemo(() => {
		const answers: Record<string, unknown> = {};
		for (const field of fillableFields) {
			const value = field.value;
			answers[field.key] =
				value instanceof Date
					? value.toISOString().slice(0, 10)
					: value;
		}
		return answers;
	}, [fillableFields]);

	const resolver = useMemo(() => {
		return async (values: unknown, context: unknown, options: unknown) => {
			const schema = buildAnswersSchema(
				fieldsForValidation,
				sectionsForVisibility,
				(values ?? {}) as Record<string, unknown>,
				ruleFields,
			);
			const zod = zodResolver(schema as never);
			return (
				zod as (a: unknown, b: unknown, c: unknown) => Promise<unknown>
			)(values, context, options) as never;
		};
	}, [fieldsForValidation, sectionsForVisibility, ruleFields]);

	const form = useForm<Record<string, unknown>>({
		resolver: resolver as never,
		values: defaultValues,
	});
	const watched = (useWatch({ control: form.control }) ?? {}) as Record<
		string,
		unknown
	>;

	const grouped = useMemo(() => {
		const visible = filterVisibleFields(
			fieldsForValidation,
			sectionsForVisibility,
			watched,
			ruleFields,
		).map((field) => field.key);
		const allowed = new Set(visible);
		const visibleFields = fillableFields.filter((field) =>
			allowed.has(field.key),
		);
		if (sectionsForVisibility.every((section) => !section.visibilityRule)) {
			return groupFieldsBySection(visibleFields, sections);
		}
		const sectionIds = getVisibleSectionIds(
			sectionsForVisibility,
			ruleFields,
			watched,
		);
		return groupFieldsBySection(visibleFields, sections).filter((group) =>
			sectionIds.has(group.section.id),
		);
	}, [
		fillableFields,
		fieldsForValidation,
		sections,
		sectionsForVisibility,
		ruleFields,
		watched,
	]);

	const confirm = trpc.confirmMyCertificateData.useMutation({
		onSuccess: async () => {
			toast.success("Dados confirmados.");
			await utils.getMyCertificateData.invalidate({ projectId });
			await utils.getMyCertificateOffer.invalidate({ projectId });
			onConfirmed?.();
			onOpenChange(false);
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível salvar seus dados.");
		},
	});

	const holderName = editedName ?? data.data?.holderName ?? "";
	const registeredName = data.data?.holderName ?? "";

	function handleSubmit(values: Record<string, unknown>) {
		// Só o que está visível nas regras de seção vai para o servidor.
		const allowed = new Set(
			filterVisibleFields(
				fieldsForValidation,
				sectionsForVisibility,
				{ ...form.getValues(), ...values },
				ruleFields,
			).map((field) => field.key),
		);
		const answers: Record<string, unknown> = {};
		for (const [key, value] of Object.entries(values)) {
			if (allowed.has(key)) answers[key] = value;
		}
		confirm.mutate({
			projectId,
			name: holderName.trim() || undefined,
			answers: answers as Record<
				string,
				string | number | boolean | string[] | null
			>,
		});
	}

	function handleOpenChange(next: boolean) {
		if (!next) setEditedName(null);
		onOpenChange(next);
	}

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			<DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[640px]">
				<DialogHeader>
					<DialogTitle>Confira seus dados</DialogTitle>
					<DialogDescription>
						Antes de emitir o certificado, por favor confirme os
						dados abaixo. <br />
						Após a emissão, os dados informados são consolidados no
						certificado.
					</DialogDescription>
				</DialogHeader>

				{data.isPending ? <Skeleton className="h-64 w-full" /> : null}

				{data.isError ? (
					<p className="text-muted-foreground text-sm">
						Não foi possível carregar seus dados. Tente novamente.
					</p>
				) : null}

				{data.data && !data.data.enrolled ? (
					<p className="text-muted-foreground text-sm">
						Você não está inscrito neste evento, então não há
						certificado para conferir.
					</p>
				) : null}

				{data.data?.enrolled ? (
					<Form {...form}>
						<form
							id="confirm-certificate-data"
							onSubmit={(event) =>
								void form.handleSubmit(handleSubmit)(event)
							}
							className="flex flex-col gap-5"
						>
							<div className="flex flex-col gap-1.5">
								<Label htmlFor="confirm-holder-name">
									Nome no certificado
								</Label>
								<Input
									id="confirm-holder-name"
									value={holderName}
									autoComplete="off"
									onChange={(event) =>
										setEditedName(event.target.value)
									}
								/>
								<p className="text-muted-foreground text-xs">
									Da sua inscrição: {registeredName || "—"}
								</p>
							</div>

							{grouped.map((group) => (
								<div
									key={group.section.id}
									className="flex flex-col gap-3"
								>
									{group.section.title ? (
										<h4 className="text-sm font-bold">
											{group.section.title}
										</h4>
									) : null}
									{group.rows.map((row, rowIndex) => (
										<div
											key={
												row.fields
													.map((field) => field.id)
													.join("-") ||
												`row-${rowIndex}`
											}
											className={
												row.fields.length === 2
													? "grid w-full grid-cols-1 gap-4 md:grid-cols-2"
													: "w-full"
											}
										>
											{row.fields.map((field) => (
												<DynamicField
													key={field.id}
													field={field}
													control={
														form.control as never
													}
													name={field.key}
												/>
											))}
										</div>
									))}
								</div>
							))}

							{lockedFields.length > 0 ? (
								<div className="flex flex-col gap-2 rounded-md border p-3">
									<p className="text-sm font-medium">
										Já registrado (só a organização altera)
									</p>
									{lockedFields.map((field) => (
										<div
											key={field.id}
											className="flex justify-between gap-3 text-sm"
										>
											<span className="text-muted-foreground">
												{field.label}
											</span>
											<span className="text-right">
												{formatValue(field.value)}
											</span>
										</div>
									))}
								</div>
							) : null}
						</form>
					</Form>
				) : null}

				<DialogFooter>
					<Button
						variant="outline"
						onClick={() => handleOpenChange(false)}
						disabled={confirm.isPending}
					>
						Cancelar
					</Button>
					<Button
						type="submit"
						form="confirm-certificate-data"
						disabled={
							confirm.isPending ||
							!data.data?.enrolled ||
							holderName.trim().length < 2
						}
					>
						{confirm.isPending ? "Salvando…" : "Salvar e continuar"}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

/** Gatilho pronto para as telas que precisam da conferência. */
export function ConfirmDataButton({
	projectId,
	label = "Conferir dados do certificado",
	onConfirmed,
}: {
	projectId: string;
	label?: string;
	onConfirmed?: () => void;
}) {
	const [open, setOpen] = useState(false);
	return (
		<>
			<Button
				variant="outline"
				size="lg"
				className="rounded-full"
				onClick={() => setOpen(true)}
			>
				<ShieldCheck className="h-4 w-4" />
				{label}
			</Button>
			<ConfirmDataDialog
				projectId={projectId}
				open={open}
				onOpenChange={setOpen}
				onConfirmed={onConfirmed}
			/>
		</>
	);
}
