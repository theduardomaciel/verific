"use client";

import { useMemo, useState } from "react";

import { zodResolver } from "@hookform/resolvers/zod";
import { Certificate, Loader2, ShieldCheck } from "lucide-react";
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

import { DynamicField } from "@/components/forms/dynamic/DynamicField";

import { groupFieldsBySection } from "@/lib/forms/layout";
import { trpc } from "@/lib/trpc/react";

/**
 * Conferência dos dados que vão para o certificado, em dois passos.
 *
 * No primeiro o titular corrige o nome e as perguntas que a organização
 * liberou para a conferência (`confirmation.editableFieldKeys`, nas
 * configurações do evento) e responde o que ainda está em branco — pergunta sem
 * resposta entra como preenchível mesmo fora da lista, porque o campo novo
 * obrigatório travaria a emissão de todo mundo. O resto não vira campo aqui: a
 * inscrição é a fonte do dado impresso.
 *
 * O segundo passo não tem campo nenhum e é onde a escrita acontece: ele mostra
 * o nome e as respostas do rascunho e, no botão, grava e emite. Antes disso nada
 * vai para o banco — abandonar na revisão não deixa correção pela metade — e,
 * depois de emitido, o snapshot não muda mais.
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
	/**
	 * Chamado no segundo passo, depois da escrita e com os dados já gravados:
	 * emite o certificado. Pode devolver a promessa da emissão — o diálogo fica
	 * aberto com o carregamento até ela responder. Sem ela o diálogo confere e
	 * grava — é o caso do atalho no perfil do evento, que não emite nada.
	 */
	onConfirmed?: () => void | Promise<unknown>;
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
	const [step, setStep] = useState<"edit" | "review">("edit");
	/**
	 * O que ele preencheu no primeiro passo. Nada é gravado antes do segundo:
	 * o rascunho fica aqui e só vira resposta no banco quando ele confirma a
	 * emissão.
	 */
	const [draft, setDraft] = useState<Record<string, unknown> | null>(null);
	/** Emissão em curso: o diálogo mostra o carregamento até ela responder. */
	const [emitting, setEmitting] = useState(false);

	const fields = useMemo(() => data.data?.fields ?? [], [data.data]);
	const sections = useMemo(() => data.data?.sections ?? [], [data.data]);

	const fillableFields = useMemo(
		() => fields.filter((field) => field.fillable),
		[fields],
	);
	// O segundo passo: nome e as respostas que o titular podia preencher, com o
	// que ele deixou no rascunho. Resposta vazia não entra — o snapshot também
	// a ignora. O resto da inscrição não aparece aqui: só o que ele pôde
	// alterar justifica uma segunda olhada.
	const reviewFields = useMemo(() => {
		if (!draft) return [];
		return fillableFields
			.map((field) => ({
				field,
				value: formatValue(draft[field.key]),
			}))
			.filter((row) => row.value !== "—");
	}, [draft, fillableFields]);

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
		// Depois que ele revisa, o formulário reabre com o rascunho: voltar do
		// segundo passo não pode descartar o que ele acabou de preencher.
		values: draft ?? defaultValues,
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
		const groups = groupFieldsBySection(visibleFields, sections);
		// Seção sem campo preenchível não entra: `groupFieldsBySection` devolve
		// todas as seções do formulário, inclusive as vazias, e aqui uma seção
		// vazia viraria um título solto — comum desde que o titular só vê o que
		// pode corrigir.
		if (sectionsForVisibility.every((section) => !section.visibilityRule)) {
			return groups.filter((group) => group.fields.length > 0);
		}
		const sectionIds = getVisibleSectionIds(
			sectionsForVisibility,
			ruleFields,
			watched,
		);
		return groups.filter(
			(group) =>
				sectionIds.has(group.section.id) && group.fields.length > 0,
		);
	}, [
		fillableFields,
		fieldsForValidation,
		sections,
		sectionsForVisibility,
		ruleFields,
		watched,
	]);

	// Título de seção só quando ele separa alguma coisa: com uma seção só — o
	// caso comum, já que a inscrição nasce com "Dados da inscrição" — ele
	// repetiria o cabeçalho do diálogo com o rótulo que a organização deu ao
	// formulário.
	const showSectionTitles = grouped.length > 1;

	// `finish` é quem grava: o erro do servidor precisa aparecer aqui, com o
	// diálogo aberto, para o titular corrigir e tentar de novo.
	const confirm = trpc.confirmMyCertificateData.useMutation({
		onError: (error) => {
			toast.error(error.message || "Não foi possível salvar seus dados.");
		},
	});

	const holderName = editedName ?? data.data?.holderName ?? "";
	const registeredName = data.data?.holderName ?? "";

	// Primeiro passo: só organiza o que vai ser revisado. Nenhuma escrita
	// enquanto ele não confirma a emissão.
	function handleReview(values: Record<string, unknown>) {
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
		setDraft(answers);
		setStep("review");
	}

	function handleOpenChange(next: boolean) {
		if (!next) {
			setEditedName(null);
			setDraft(null);
			setEmitting(false);
			setStep("edit");
		}
		onOpenChange(next);
	}

	// Emissão em curso: o diálogo fica aberto com o carregamento até o
	// documento sair, em vez de sumir e deixar a pessoa sem referência.
	async function emitCertificate() {
		if (!onConfirmed) return;
		setEmitting(true);
		try {
			await onConfirmed();
			// O sucesso abre o diálogo do certificado; este se retira.
			handleOpenChange(false);
		} catch {
			// O cartão já avisa o erro; o resumo volta para tentar de novo.
		} finally {
			setEmitting(false);
		}
	}

	// Última ação do diálogo, no passo sem campos: é aqui que os dados vão para
	// o banco, imediatamente antes da emissão — o snapshot é lido do que ficou
	// gravado, então a emissão só pode começar depois desta resposta.
	function finish() {
		confirm.mutate(
			{
				projectId,
				name: holderName.trim() || undefined,
				answers: (draft ?? {}) as Record<
					string,
					string | number | boolean | string[] | null
				>,
			},
			{
				onSuccess: () => {
					// O nome corrigido é o mesmo que a oferta de emissão usa.
					void utils.getMyCertificateData.invalidate({ projectId });
					void utils.getMyCertificateOffer.invalidate({ projectId });
					// Sem emissão a disparar (atalho no perfil), o toast é o
					// único aviso e o diálogo encerra.
					if (!onConfirmed) {
						toast.success("Dados confirmados.");
						handleOpenChange(false);
						return;
					}
					void emitCertificate();
				},
			},
		);
	}

	return (
		<Dialog open={open} onOpenChange={handleOpenChange}>
			{/* Sem `relative` aqui: o conteúdo já é `fixed` (é ele que centraliza
			    com translate) e serve de âncora para o véu absoluto. */}
			<DialogContent
				className="max-h-[90vh] overflow-y-auto sm:max-w-[640px] lg:max-w-[760px]"
				// Gravação/emissão em curso: o diálogo não some por um clique
				// fora nem por Esc, para a pessoa não perder o contexto.
				onEscapeKeyDown={(event) => {
					if (emitting || confirm.isPending) event.preventDefault();
				}}
				onPointerDownOutside={(event) => {
					if (emitting || confirm.isPending) event.preventDefault();
				}}
			>
				{/* A troca de passo remonta header, corpo e rodapé com animação de
				    entrada: de "confira" para "confirme" não dá um salto seco. As
				    chaves precisam ser únicas entre os irmãos (header/rodapé). */}
				<DialogHeader
					key={`header-${step}`}
					className="animate-in fade-in-0 slide-in-from-top-2 duration-200"
				>
					<DialogTitle>
						{step === "review"
							? "Confirme a emissão"
							: "Confira seus dados"}
					</DialogTitle>
					<DialogDescription>
						{step === "review"
							? "Confirme as informações que serão impressas no certificado. Após a emissão, não é possível alterá-las."
							: "Ajuste as informações que constarão no certificado. O restante permanece como consta na inscrição."}
					</DialogDescription>
				</DialogHeader>

				{data.isPending ? (
					<div
						role="status"
						className="text-muted-foreground flex flex-col items-center justify-center gap-3 pt-8 pb-4 text-sm"
					>
						<Loader2 className="h-6 w-6 animate-spin" />
						Carregando seus dados…
					</div>
				) : null}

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

				{data.data?.enrolled && step === "review" ? (
					// Colunas acompanham a largura do diálogo: o nome ocupa a
					// linha inteira e as respostas se distribuem.
					<dl className="animate-in fade-in-0 zoom-in-95 grid grid-cols-1 gap-x-6 gap-y-4 text-sm duration-200 sm:grid-cols-2 lg:grid-cols-3">
						<div className="col-span-full flex flex-col gap-0.5">
							<dt className="text-muted-foreground text-xs">
								Nome no certificado
							</dt>
							<dd className="font-medium">{holderName || "—"}</dd>
						</div>
						{reviewFields.map((row) => (
							<div
								key={row.field.id}
								className="flex min-w-0 flex-col gap-0.5"
							>
								<dt className="text-muted-foreground text-xs">
									{row.field.label}
								</dt>
								<dd className="break-words">{row.value}</dd>
							</div>
						))}
					</dl>
				) : null}

				{data.data?.enrolled && step === "edit" ? (
					<Form {...form}>
						<form
							id="confirm-certificate-data"
							onSubmit={(event) =>
								void form.handleSubmit(handleReview)(event)
							}
							className="animate-in fade-in-0 zoom-in-95 flex flex-col gap-5 duration-200"
						>
							<div className="flex flex-col gap-1.5">
								<Label htmlFor="confirm-holder-name">
									Nome no certificado
								</Label>
								{/* O nome registrado vira placeholder: limpar o
								    campo devolve o valor da inscrição como
								    referência, sem repetir o que já está nele. */}
								<Input
									id="confirm-holder-name"
									value={holderName}
									placeholder={registeredName}
									autoComplete="off"
									onChange={(event) =>
										setEditedName(event.target.value)
									}
								/>
							</div>

							{grouped.map((group) => (
								<div
									key={group.section.id}
									className="flex flex-col gap-3"
								>
									{showSectionTitles &&
									group.section.title ? (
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
						</form>
					</Form>
				) : null}

				<DialogFooter
					key={`footer-${step}`}
					className="animate-in fade-in-0 slide-in-from-bottom-2 relative z-20 duration-200"
				>
					{step === "review" ? (
						<>
							<Button
								variant="outline"
								onClick={() => setStep("edit")}
								disabled={confirm.isPending || emitting}
							>
								Voltar
							</Button>
							<Button
								onClick={finish}
								disabled={confirm.isPending || emitting}
							>
								{confirm.isPending || emitting ? (
									<Loader2 className="animate-spin" />
								) : onConfirmed ? (
									<Certificate />
								) : null}
								{emitting
									? "Emitindo…"
									: confirm.isPending
										? "Confirmando…"
										: onConfirmed
											? "Emitir certificado"
											: "Concluir"}
							</Button>
						</>
					) : (
						<>
							<Button
								variant="outline"
								onClick={() => handleOpenChange(false)}
							>
								Cancelar
							</Button>
							{/* Nada é gravado aqui: este botão só leva à revisão. */}
							<Button
								type="submit"
								form="confirm-certificate-data"
								disabled={
									!data.data?.enrolled ||
									holderName.trim().length < 2
								}
							>
								Continuar
							</Button>
						</>
					)}
				</DialogFooter>

				{/* Emissão em curso: o resumo continua ali, coberto por um véu
				    com o spinner. O véu cobre o diálogo inteiro — dentro do
				    wrapper do corpo ele parava no padding e o blur aparecia
				    cortado nas laterais. O rodapé fica acima (z-20). */}
				{emitting ? (
					<div
						role="status"
						className="bg-background/80 animate-in fade-in-0 absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 backdrop-blur-sm duration-200"
					>
						<Loader2 className="text-primary h-7 w-7 animate-spin" />
						<span className="text-sm font-medium">
							Emitindo seu certificado…
						</span>
					</div>
				) : null}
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
