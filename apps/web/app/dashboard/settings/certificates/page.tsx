"use client";

import { useMemo, useState } from "react";

import { Info, Lock, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import type { RouterOutput } from "@verific/api";
import { activityMinutes } from "@verific/api/certificates/activity-load";
import {
	allowsPerActivityParticipant,
	CERTIFICATE_ISSUANCE_MODE_LABELS,
	CERTIFICATE_SIGNATURE_POLICY_HINTS,
	CERTIFICATE_SIGNATURE_POLICY_LABELS,
	CERTIFICATE_MODALITY_LABELS,
	parseCertificateSettings,
	type CertificateSettings,
	type PerActivityParticipantSelection,
} from "@verific/drizzle/certificate-settings";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@/components/ui/dialog";
import { InfoTip } from "@/components/ui/info-tip";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LabelWithTip } from "@/components/ui/label-with-tip";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { useDashboard } from "@/components/dashboard/dashboard-context";

import { trpc } from "@/lib/trpc/react";

import {
	toggleActivity,
	toggleListedActivities,
	visibleSelectionState,
} from "./activity-selection";

function Section({
	title,
	description,
	sealed,
	children,
}: {
	title: string;
	description?: string;
	/** Regras seladas: desabilita os controles depois da primeira emissão. */
	sealed?: boolean;
	children: React.ReactNode;
}) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				{description ? (
					<CardDescription>{description}</CardDescription>
				) : null}
			</CardHeader>
			<CardContent>
				{/* O `fieldset` desabilita os campos nativos (input, textarea);
				    os controles do Radix (Select, Switch) leem apenas a própria
				    prop `disabled`, por isso ela é passada em cada um abaixo. */}
				<fieldset
					disabled={sealed}
					className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0"
				>
					{children}
				</fieldset>
			</CardContent>
		</Card>
	);
}

function Field({
	label,
	tip,
	hint,
	children,
}: {
	label: string;
	/** Explicação do campo: fica no tooltip ao lado do rótulo. */
	tip?: string;
	/** Regra que precisa ser lida antes de digitar. */
	hint?: string;
	children: React.ReactNode;
}) {
	return (
		<div className="flex flex-col gap-1.5">
			{tip ? (
				<LabelWithTip tip={tip}>{label}</LabelWithTip>
			) : (
				<Label>{label}</Label>
			)}
			{children}
			{hint ? (
				<p className="text-muted-foreground text-xs">{hint}</p>
			) : null}
		</div>
	);
}

export default function CertificateSettingsPage() {
	const { projectId } = useDashboard();
	const query = trpc.getCertificateSettings.useQuery({ projectId });

	if (query.isPending) {
		return (
			<div className="flex flex-col gap-4">
				<Skeleton className="h-40 w-full" />
				<Skeleton className="h-40 w-full" />
			</div>
		);
	}

	if (query.isError || !query.data) {
		return (
			<p className="text-muted-foreground text-sm">
				Não foi possível carregar as configurações de certificados.
			</p>
		);
	}

	return (
		<CertificateSettingsForm
			key={projectId}
			projectId={projectId}
			initial={parseCertificateSettings(query.data.settings)}
			seal={query.data.seal}
		/>
	);
}

function CertificateSettingsForm({
	projectId,
	initial,
	seal,
}: {
	projectId: string;
	initial: CertificateSettings;
	seal: RouterOutput["getCertificateSettings"]["seal"];
}) {
	const utils = trpc.useUtils();
	const [settings, setSettings] = useState<CertificateSettings>(initial);

	const save = trpc.updateCertificateSettings.useMutation({
		onSuccess: async () => {
			await utils.getCertificateSettings.invalidate({ projectId });
			toast.success("Configurações de certificados salvas.");
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível salvar.");
		},
	});

	// O último escopo ligado não pode ser desligado: o evento precisa deixar
	// ao menos um documento para o titular emitir.
	const enabledHolderScopes = Object.values(settings.holderScopes).filter(
		Boolean,
	).length;
	const { isOwner } = useDashboard();
	const [reopenOpen, setReopenOpen] = useState(false);
	const [reason, setReason] = useState("");
	const reopen = trpc.reopenCertificationSeal.useMutation({
		onSuccess: async (result) => {
			await utils.getCertificateSettings.invalidate({ projectId });
			toast.success(
				`Emissão reaberta. ${result.revoked} certificado(s) revogado(s).`,
			);
			setReopenOpen(false);
			setReason("");
		},
		onError: (error) => {
			toast.error(error.message || "Não foi possível reabrir a emissão.");
		},
	});
	const sealed = seal.sealed;

	// Comparação crua, de propósito: o formulário passa por estados
	// intermediários inválidos (por período sem nenhum período, por exemplo)
	// em que `parseCertificateSettings` devolve defaults dos dois lados e
	// diria "salvo" com alteração pendente. Um espaço sobrando marcando
	// "não salvo" incomoda; um botão travado com alteração real bloqueia.
	const dirty = useMemo(
		() => JSON.stringify(settings) !== JSON.stringify(initial),
		[settings, initial],
	);

	const activities = trpc.listCertificateActivities.useQuery({ projectId });
	const fields = trpc.getCertificateFieldOptions.useQuery({ projectId });

	const update = <K extends keyof CertificateSettings>(
		key: K,
		value: CertificateSettings[K],
	) => setSettings((current) => ({ ...current, [key]: value }));

	const [activityFilter, setActivityFilter] = useState("");
	// `issuable` é a mesma conta da emissão: carga declarada ou a soma das
	// sessões. Sem nenhuma das duas não há horas para certificar.
	const activityItems = useMemo(
		() =>
			(activities.data ?? []).map((activity) => ({
				id: activity.id,
				name: activity.name,
				issuable: activityMinutes(activity) > 0,
			})),
		[activities.data],
	);

	const activityChoices = useMemo(() => {
		const term = activityFilter.trim().toLowerCase();
		return activityItems.filter(
			(activity) => !term || activity.name.toLowerCase().includes(term),
		);
	}, [activityItems, activityFilter]);

	// O universo da seleção são as atividades emissíveis; marcar e desmarcar de
	// uma vez agem sobre o recorte que o filtro está mostrando.
	const issuableIds = useMemo(
		() =>
			activityItems
				.filter((item) => item.issuable)
				.map((item) => item.id),
		[activityItems],
	);
	const visibleIssuableIds = useMemo(
		() =>
			activityChoices
				.filter((item) => item.issuable)
				.map((item) => item.id),
		[activityChoices],
	);

	const participates = (activityId: string) =>
		allowsPerActivityParticipant(settings, activityId);

	const applyActivitySelection = (
		selection: PerActivityParticipantSelection,
	) => setSettings((current) => ({ ...current, ...selection }));

	function toggleParticipating(activityId: string, checked: boolean) {
		applyActivitySelection(
			toggleActivity({
				selection: settings,
				issuableIds,
				activityId,
				checked,
			}),
		);
	}

	const updateIssuer = <K extends keyof CertificateSettings["issuer"]>(
		key: K,
		value: CertificateSettings["issuer"][K],
	) =>
		setSettings((current) => ({
			...current,
			issuer: { ...current.issuer, [key]: value },
		}));

	const updateReception = <K extends keyof CertificateSettings["reception"]>(
		key: K,
		value: CertificateSettings["reception"][K],
	) =>
		setSettings((current) => ({
			...current,
			reception: { ...current.reception, [key]: value },
		}));

	const updateMinimum = <
		K extends keyof CertificateSettings["minimumWorkload"],
	>(
		key: K,
		value: CertificateSettings["minimumWorkload"][K],
	) =>
		setSettings((current) => ({
			...current,
			minimumWorkload: { ...current.minimumWorkload, [key]: value },
		}));

	return (
		<div className="flex flex-col gap-6">
			<div>
				<h2 className="text-2xl font-semibold">Certificados</h2>
				<p className="text-muted-foreground text-sm">
					Defina o emissor, o crédito de participação no evento, a
					regra de carga mínima e o que aparece na verificação
					pública.
				</p>
			</div>

			{sealed ? (
				<Alert>
					<Lock />
					<AlertTitle>Emissão selada</AlertTitle>
					<AlertDescription className="flex flex-col gap-3">
						<p>
							Este evento já tem {seal.certificateCount}{" "}
							certificado(s) emitido(s)
							{seal.sealedAt
								? ` desde ${formatInstant(seal.sealedAt, DEFAULT_TIME_ZONE, { dateStyle: "short" })}`
								: ""}
							. Modo de emissão, crédito de participação no
							evento, carga mínima, sobreposição e escopos por
							atividade não mudam mais: alterar isso deixaria a
							mesma pessoa acumular documentos com as mesmas
							horas.
						</p>
						{isOwner ? (
							<Button
								variant="outline"
								size="sm"
								className="self-start"
								onClick={() => setReopenOpen(true)}
							>
								Reabrir emissão
							</Button>
						) : (
							<p className="text-xs">
								Só o dono do evento pode reabrir a emissão.
							</p>
						)}
					</AlertDescription>
				</Alert>
			) : null}

			<Dialog open={reopenOpen} onOpenChange={setReopenOpen}>
				<DialogContent className="sm:max-w-[460px]">
					<DialogHeader>
						<DialogTitle>Reabrir a emissão?</DialogTitle>
						<DialogDescription>
							Isso revoga os certificados ativos deste evento e
							libera as regras de novo. Os PDFs já baixados não
							voltam: a verificação pública passa a mostrar cada
							código como revogado, e a reemissão gera códigos
							novos.
						</DialogDescription>
					</DialogHeader>
					<Field label="Motivo" hint="Mínimo de 10 caracteres.">
						<Textarea
							value={reason}
							onChange={(event) => setReason(event.target.value)}
							rows={3}
							placeholder="Ex.: o crédito de participação no evento estava errado e o evento ainda não terminou."
						/>
					</Field>
					<DialogFooter>
						<Button
							variant="outline"
							disabled={reopen.isPending}
							onClick={() => setReopenOpen(false)}
						>
							Cancelar
						</Button>
						<Button
							variant="destructive"
							disabled={
								reopen.isPending || reason.trim().length < 10
							}
							onClick={() =>
								reopen.mutate({
									projectId,
									reason: reason.trim(),
								})
							}
						>
							{reopen.isPending
								? "Reabrindo…"
								: "Revogar e reabrir"}
						</Button>
					</DialogFooter>
				</DialogContent>
			</Dialog>

			<Section
				title="Quem emite"
				description="A organização emite para quem escolher, ou convida cada titular a emitir o próprio certificado."
				sealed={sealed}
			>
				<Field
					label="Modo de emissão"
					tip={
						settings.issuance.mode === "on_demand"
							? "Um convite por e-mail avisa quem tem horas contabilizadas. Na página de certificados, o titular emite o que estiver liberado em “Documentos do titular”."
							: "A prévia de emissão continua no painel de certificados, com seleção manual e ajustes por pessoa."
					}
				>
					<Select
						disabled={sealed}
						value={settings.issuance.mode}
						onValueChange={(mode) =>
							setSettings((current) => ({
								...current,
								issuance: {
									mode: mode as "organizer" | "on_demand",
								},
							}))
						}
					>
						<SelectTrigger className="text-sm">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{Object.entries(
								CERTIFICATE_ISSUANCE_MODE_LABELS,
							).map(([value, label]) => (
								<SelectItem key={value} value={value}>
									{label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</Field>
			</Section>

			<Section
				title="Assinaturas"
				description="Quem precisa assinar os certificados e se a emissão aguarda essas assinaturas. A coleta é feita por link pessoal, com confirmação por e-mail."
				sealed={sealed}
			>
				<Field
					label="Coleta de assinatura"
					tip={
						CERTIFICATE_SIGNATURE_POLICY_HINTS[
							settings.signaturePolicy.mode
						]
					}
				>
					<Select
						disabled={sealed}
						value={settings.signaturePolicy.mode}
						onValueChange={(mode) =>
							setSettings((current) => ({
								...current,
								signaturePolicy: {
									mode: mode as
										| "none"
										| "collect"
										| "required",
								},
							}))
						}
					>
						<SelectTrigger className="text-sm">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{Object.entries(
								CERTIFICATE_SIGNATURE_POLICY_LABELS,
							).map(([value, label]) => (
								<SelectItem key={value} value={value}>
									{label}
								</SelectItem>
							))}
						</SelectContent>
					</Select>
				</Field>
			</Section>

			<Section
				title="Registro de assinaturas no PDF"
				description="Uma segunda página no certificado, com quem assinou, quando e por qual método, pensada para quem recebe o arquivo. Os dados pessoais do signatário só constam se você marcar abaixo."
			>
				<Field
					label="Anexar o registro ao certificado"
					tip="Desligue para emitir o certificado em uma página, mesmo com assinaturas coletadas."
				>
					<div className="flex items-center gap-2">
						<Checkbox
							id="signature-log-enabled"
							checked={settings.signatureLog.enabled}
							onCheckedChange={(checked) =>
								setSettings((current) => ({
									...current,
									signatureLog: {
										...current.signatureLog,
										enabled: checked === true,
									},
								}))
							}
						/>
						<Label
							htmlFor="signature-log-enabled"
							className="text-sm font-normal"
						>
							Incluir página de registro
						</Label>
					</div>
				</Field>
				<div className="flex flex-col gap-2 text-sm">
					<LabelWithTip tip="Nome, cargo, método e datas constam sempre, pois são o que a assinatura atesta. E-mail, CPF e IP passam a constar no arquivo se marcados, e o PDF pode ser encaminhado a terceiros.">
						Dados pessoais no registro
					</LabelWithTip>
					<div className="grid gap-2 sm:grid-cols-3">
						{(
							[
								["showEmail", "E-mail do signatário"],
								["showCpf", "CPF do signatário"],
								["showIp", "IP de origem"],
							] as const
						).map(([key, label]) => (
							<div key={key} className="flex items-center gap-2">
								<Checkbox
									id={`signature-log-${key}`}
									checked={settings.signatureLog[key]}
									onCheckedChange={(checked) =>
										setSettings((current) => ({
											...current,
											signatureLog: {
												...current.signatureLog,
												[key]: checked === true,
											},
										}))
									}
								/>
								<Label
									htmlFor={`signature-log-${key}`}
									className="text-sm font-normal"
								>
									{label}
								</Label>
							</div>
						))}
					</div>
				</div>
			</Section>

			<Section
				title="Documentos do titular"
				description="No modo de emissão pelo próprio titular, escolha o que aparece na página de certificados. A emissão pela organização não muda."
			>
				<div className="flex flex-col gap-4">
					{(
						[
							{
								scope: "event",
								label: "Total do evento",
								hint: "Cobre o evento inteiro. Emitir este documento fecha os por atividade e o de participação no evento.",
							},
							{
								scope: "reception",
								label: "Participação no evento",
								hint: "Só as horas de presença no evento, sem as atividades.",
							},
							{
								scope: "activity",
								label: "Por atividade",
								hint: "Um documento por atividade liberada, incluindo monitoria e palestra.",
							},
						] as const
					).map((option) => (
						<div
							key={option.scope}
							className="flex items-start gap-3"
						>
							<Switch
								id={`holder-scope-${option.scope}`}
								disabled={
									settings.issuance.mode !== "on_demand" ||
									(settings.holderScopes[option.scope] &&
										enabledHolderScopes === 1)
								}
								checked={settings.holderScopes[option.scope]}
								onCheckedChange={(checked) =>
									setSettings((current) => ({
										...current,
										holderScopes: {
											...current.holderScopes,
											[option.scope]: checked,
										},
									}))
								}
							/>
							<div className="flex flex-col gap-1">
								<Label htmlFor={`holder-scope-${option.scope}`}>
									{option.label}
								</Label>
								<p className="text-muted-foreground text-xs">
									{option.hint}
								</p>
							</div>
						</div>
					))}
					{settings.issuance.mode === "on_demand" ? null : (
						<Alert>
							<Info />
							<AlertDescription>
								Hoje a emissão é pela organização. Estas opções
								passam a valer quando o modo de emissão mudar.
							</AlertDescription>
						</Alert>
					)}
				</div>
			</Section>

			<Section
				title="Emissor"
				description="Usado no texto inicial dos modelos e na página de verificação."
			>
				<Field label="Instituição emissora">
					<Input
						value={settings.issuer.institution}
						onChange={(event) =>
							updateIssuer("institution", event.target.value)
						}
						placeholder="Instituto de Computação da Universidade Federal de Alagoas (UFAL)"
					/>
				</Field>
				<div className="grid gap-4 sm:grid-cols-3">
					<Field label="Artigo" tip="O, A ou vazio (texto editável).">
						<Select
							value={
								settings.issuer.institutionArticle || "__none__"
							}
							onValueChange={(value) =>
								updateIssuer(
									"institutionArticle",
									(value === "__none__" ? "" : value) as
										| "O"
										| "A"
										| "",
								)
							}
						>
							<SelectTrigger className="text-sm">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="O">O</SelectItem>
								<SelectItem value="A">A</SelectItem>
								<SelectItem value="__none__">—</SelectItem>
							</SelectContent>
						</Select>
					</Field>
					<Field label="Edição">
						<Input
							value={settings.issuer.edition ?? ""}
							onChange={(event) =>
								updateIssuer(
									"edition",
									event.target.value || null,
								)
							}
							placeholder="8ª"
						/>
					</Field>
					<Field label="Sigla">
						<Input
							value={settings.issuer.acronym ?? ""}
							onChange={(event) =>
								updateIssuer(
									"acronym",
									event.target.value || null,
								)
							}
							placeholder="Secomp"
						/>
					</Field>
				</div>
				<Field label="Modalidade">
					<Select
						value={settings.issuer.modality}
						onValueChange={(value) =>
							updateIssuer(
								"modality",
								value as CertificateSettings["issuer"]["modality"],
							)
						}
					>
						<SelectTrigger className="text-sm">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							{Object.entries(CERTIFICATE_MODALITY_LABELS).map(
								([value, label]) => (
									<SelectItem key={value} value={value}>
										{label}
									</SelectItem>
								),
							)}
						</SelectContent>
					</Select>
				</Field>
			</Section>

			<Section
				title="Crédito de participação no evento"
				description="Horas de presença, somadas à carga das atividades assistidas. É o que o documento “Participação no evento” cobre sozinho. No modo fixo, cada dia vale X minutos com check-in no credenciamento ou presença em atividade."
				sealed={sealed}
			>
				<div className="flex items-start gap-3">
					<Switch
						disabled={sealed}
						id="reception-requires-activity"
						checked={settings.reception.requiresActivity}
						onCheckedChange={(checked) =>
							updateReception("requiresActivity", checked)
						}
					/>
					<div className="flex flex-col gap-1">
						<Label htmlFor="reception-requires-activity">
							Só creditar as horas de participação a quem assistiu
							a alguma atividade
						</Label>
					</div>
				</div>

				<Field label="Modo">
					<Select
						disabled={sealed}
						value={settings.reception.mode}
						onValueChange={(value) =>
							updateReception(
								"mode",
								value as "fixed" | "periods",
							)
						}
					>
						<SelectTrigger className="text-sm">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="fixed">Fixo por dia</SelectItem>
							<SelectItem value="periods">Por período</SelectItem>
						</SelectContent>
					</Select>
				</Field>

				{settings.reception.mode === "fixed" ? (
					<Field label="Minutos por dia">
						<Input
							type="number"
							min={0}
							value={settings.reception.fixedMinutesPerDay}
							onChange={(event) =>
								updateReception(
									"fixedMinutesPerDay",
									Number(event.target.value),
								)
							}
						/>
					</Field>
				) : (
					<div className="flex flex-col gap-3">
						{settings.reception.periods.map((period, index) => (
							<div
								key={period.id}
								className="grid gap-2 rounded-md border p-3 sm:grid-cols-5"
							>
								<Field label="Rótulo">
									<Input
										value={period.label}
										onChange={(event) => {
											const periods = [
												...settings.reception.periods,
											];
											periods[index] = {
												...period,
												label: event.target.value,
											};
											updateReception("periods", periods);
										}}
									/>
								</Field>
								<Field label="Início">
									<Input
										type="time"
										value={period.start}
										onChange={(event) => {
											const periods = [
												...settings.reception.periods,
											];
											periods[index] = {
												...period,
												start: event.target.value,
											};
											updateReception("periods", periods);
										}}
									/>
								</Field>
								<Field label="Fim">
									<Input
										type="time"
										value={period.end}
										onChange={(event) => {
											const periods = [
												...settings.reception.periods,
											];
											periods[index] = {
												...period,
												end: event.target.value,
											};
											updateReception("periods", periods);
										}}
									/>
								</Field>
								<Field label="Minutos">
									<Input
										type="number"
										min={0}
										value={period.minutes}
										onChange={(event) => {
											const periods = [
												...settings.reception.periods,
											];
											periods[index] = {
												...period,
												minutes: Number(
													event.target.value,
												),
											};
											updateReception("periods", periods);
										}}
									/>
								</Field>
								<Button
									type="button"
									variant="destructive"
									className="self-end"
									onClick={() =>
										updateReception(
											"periods",
											settings.reception.periods.filter(
												(item) => item.id !== period.id,
											),
										)
									}
								>
									Remover
								</Button>
							</div>
						))}
						<Button
							type="button"
							variant="outline"
							onClick={() =>
								updateReception("periods", [
									...settings.reception.periods,
									{
										id: crypto.randomUUID(),
										label: `Período ${settings.reception.periods.length + 1}`,
										start: "08:00",
										end: "12:00",
										minutes: 30,
									},
								])
							}
						>
							Adicionar período
						</Button>
					</div>
				)}
			</Section>

			<Section
				title="Carga mínima"
				description="Aplicada apenas ao certificado de participação do evento inteiro."
				sealed={sealed}
			>
				<div className="flex items-center gap-3">
					<Switch
						disabled={sealed}
						checked={settings.minimumWorkload.enabled}
						onCheckedChange={(checked) =>
							updateMinimum("enabled", checked)
						}
					/>
					<p className="text-sm font-medium">
						Exigir carga mínima para emitir
					</p>
				</div>
				{settings.minimumWorkload.enabled ? (
					<>
						<Field label="Carga mínima (minutos)">
							<Input
								type="number"
								min={1}
								value={settings.minimumWorkload.minutes}
								onChange={(event) =>
									updateMinimum(
										"minutes",
										Number(event.target.value),
									)
								}
							/>
						</Field>
						<div className="flex items-center gap-3">
							<Switch
								disabled={sealed}
								checked={settings.minimumWorkload.notify}
								onCheckedChange={(checked) =>
									updateMinimum("notify", checked)
								}
							/>
							<p className="text-sm">
								Enviar e-mail neutro para quem não atingir o
								mínimo
							</p>
						</div>
					</>
				) : null}
			</Section>

			<Section
				title="Verificação pública"
				description="A página de verificação mostra apenas os campos permitidos."
			>
				<Field label="Nome do titular">
					<Select
						value={settings.publicPage.nameMode}
						onValueChange={(value) =>
							setSettings((current) => ({
								...current,
								publicPage: {
									...current.publicPage,
									nameMode: value as "full" | "masked",
								},
							}))
						}
					>
						<SelectTrigger className="text-sm">
							<SelectValue />
						</SelectTrigger>
						<SelectContent>
							<SelectItem value="full">Nome completo</SelectItem>
							<SelectItem value="masked">
								Nome mascarado
							</SelectItem>
						</SelectContent>
					</Select>
				</Field>

				<div className="flex flex-col gap-2">
					<Label>Campos do formulário exibidos</Label>
					<div className="grid gap-2 sm:grid-cols-2">
						{(fields.data?.fields ?? []).map((field) => {
							const sensitive =
								field.type === "phone" ||
								field.type === "cpf" ||
								field.type === "email" ||
								field.type === "date" ||
								/cpf|telefone|phone|e-?mail|nascimento|birth/i.test(
									field.label,
								);
							const checked =
								settings.publicPage.allowedFormFieldKeys.includes(
									field.key,
								);
							return (
								<div
									key={field.key}
									className="flex items-start gap-2"
								>
									<Checkbox
										id={`public-field-${field.key}`}
										checked={checked}
										onCheckedChange={(next) =>
											setSettings((current) => ({
												...current,
												publicPage: {
													...current.publicPage,
													allowedFormFieldKeys:
														next === true
															? [
																	...current
																		.publicPage
																		.allowedFormFieldKeys,
																	field.key,
																]
															: current.publicPage.allowedFormFieldKeys.filter(
																	(key) =>
																		key !==
																		field.key,
																),
												},
											}))
										}
									/>
									<div className="flex flex-col">
										<Label
											htmlFor={`public-field-${field.key}`}
											className="text-sm font-normal"
										>
											{field.label}
										</Label>
										{sensitive ? (
											<span className="text-destructive text-xs">
												Campo sensível — revise antes de
												expor.
											</span>
										) : null}
									</div>
								</div>
							);
						})}
					</div>
				</div>
			</Section>

			<Section
				title="Certificados por atividade"
				description="Monitores e palestrantes podem receber um certificado por atividade ou um agregado."
				sealed={sealed}
			>
				<div className="grid gap-4 sm:grid-cols-2">
					<Field label="Palestrantes">
						<Select
							disabled={sealed}
							value={settings.speakerMode}
							onValueChange={(value) =>
								update(
									"speakerMode",
									value as "aggregate" | "per_activity",
								)
							}
						>
							<SelectTrigger className="text-sm">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="aggregate">
									Agregado
								</SelectItem>
								<SelectItem value="per_activity">
									Por atividade
								</SelectItem>
							</SelectContent>
						</Select>
					</Field>
					<Field label="Monitores">
						<Select
							disabled={sealed}
							value={settings.monitorMode}
							onValueChange={(value) =>
								update(
									"monitorMode",
									value as "aggregate" | "per_activity",
								)
							}
						>
							<SelectTrigger className="text-sm">
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								<SelectItem value="aggregate">
									Agregado
								</SelectItem>
								<SelectItem value="per_activity">
									Por atividade
								</SelectItem>
							</SelectContent>
						</Select>
					</Field>
				</div>

				<div className="flex flex-col gap-2">
					<LabelWithTip
						tip="As horas da atividade também entram no total do evento; por isso os dois documentos não devem ser somados — a verificação pública mostra a relação entre eles. Atividades sem carga horária e sem horário definido ficam de fora."
						tipLabel="O que este documento cobre"
					>
						Atividades que emitem certificado de participação
					</LabelWithTip>
					<Input
						value={activityFilter}
						onChange={(event) =>
							setActivityFilter(event.target.value)
						}
						placeholder="Filtrar atividades…"
						className="text-sm"
					/>
					{activityChoices.length === 0 ? (
						<p className="text-muted-foreground text-sm">
							{activities.data?.length
								? "Nenhuma atividade com esse nome."
								: "O evento ainda não tem atividades."}
						</p>
					) : (
						<>
							{visibleIssuableIds.length === 0 ? null : (
								<div className="flex items-center gap-2">
									<Checkbox
										id="activity-list-all"
										disabled={sealed}
										checked={visibleSelectionState(
											settings,
											visibleIssuableIds,
										)}
										onCheckedChange={(checked) =>
											applyActivitySelection(
												toggleListedActivities({
													selection: settings,
													issuableIds,
													visibleIssuableIds,
													checked: checked === true,
												}),
											)
										}
									/>
									<Label
										htmlFor="activity-list-all"
										className="text-sm font-normal"
									>
										{activityFilter.trim()
											? "Marcar as atividades filtradas"
											: "Marcar todas as atividades"}
									</Label>
								</div>
							)}
							<div className="grid max-h-64 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
								{activityChoices.map((activity) => (
									<div
										key={activity.id}
										className="flex items-center gap-2"
									>
										<Checkbox
											id={`activity-${activity.id}`}
											disabled={
												sealed || !activity.issuable
											}
											checked={
												activity.issuable &&
												participates(activity.id)
											}
											onCheckedChange={(checked) =>
												toggleParticipating(
													activity.id,
													checked === true,
												)
											}
										/>
										<Label
											htmlFor={`activity-${activity.id}`}
											className="text-sm font-normal"
										>
											{activity.name}
										</Label>
										{activity.issuable ? null : (
											<InfoTip
												text="Sem carga horária e sem horário de sessão: não há horas para o documento."
												label="Por que esta atividade não emite"
											/>
										)}
									</div>
								))}
							</div>
						</>
					)}
				</div>

				<div className="flex flex-col gap-3 rounded-md border p-3">
					<div className="flex items-start gap-3">
						<Switch
							disabled={sealed}
							id="overlap-policy"
							checked={settings.overlapPolicy === "block"}
							onCheckedChange={(checked) =>
								update(
									"overlapPolicy",
									checked ? "block" : "allow",
								)
							}
						/>
						<div className="flex flex-col gap-1">
							<Label htmlFor="overlap-policy">
								Não emitir o total do evento e as partes para a
								mesma pessoa
							</Label>
							<p className="text-muted-foreground text-xs">
								Ter o total do evento impede a emissão dos
								documentos por atividade e do de participação na
								mesma pessoa e tipo, e ter qualquer um desses
								impede a emissão do total. Desative apenas se a
								instituição aceita documentos sobrepostos.
							</p>
						</div>
					</div>
					{settings.overlapPolicy === "allow" ? (
						<Alert className="border-warning/30 bg-warning/5 [&>svg]:text-warning">
							<TriangleAlert />
							<AlertTitle>Risco de uso indevido</AlertTitle>
							<AlertDescription>
								Com a sobreposição liberada, a mesma pessoa pode
								baixar o total do evento e os certificados por
								atividade e somar as cargas por conta própria,
								apresentando os documentos como se as horas não
								se repetissem. <br /> O sistema não soma essas
								cargas e a verificação pública mostra a relação
								entre elas, mas cada PDF é um documento
								independente e pode ser usado de má-fé. Mantenha
								a opção ativada, a menos que a instituição
								aceite documentos sobrepostos.
							</AlertDescription>
						</Alert>
					) : null}
				</div>
			</Section>

			<Section
				title="Nome por evento"
				description="Participantes podem corrigir o nome do certificado antes do arquivamento."
			>
				<div className="flex items-center gap-3">
					<Switch
						checked={settings.nameEdit.allowParticipantEdit}
						onCheckedChange={(checked) =>
							setSettings((current) => ({
								...current,
								nameEdit: { allowParticipantEdit: checked },
							}))
						}
					/>
					<p className="text-sm">
						Permitir que participantes editem o nome do evento
					</p>
				</div>
				<Alert>
					<Info />
					<AlertDescription>
						Organizadores sempre podem corrigir via
						emissão/reemissão. Após arquivar, só a organização
						corrige.
					</AlertDescription>
				</Alert>
			</Section>

			<Section
				title="Campos da conferência"
				description="Antes da emissão, o titular pode revisar os dados que serão incluídos no certificado. Defina quais perguntas poderão ser editadas nessa etapa; as demais serão exibidas apenas para consulta."
			>
				<div className="flex flex-col gap-2">
					{(fields.data?.fields ?? []).length === 0 ? (
						<p className="text-muted-foreground text-sm">
							Publique o formulário do evento para escolher os
							campos.
						</p>
					) : (
						<div className="grid gap-2 sm:grid-cols-2">
							{(fields.data?.fields ?? []).map((field) => (
								<div
									key={field.key}
									className="flex items-center gap-2"
								>
									<Checkbox
										id={`confirmation-field-${field.key}`}
										checked={settings.confirmation.editableFieldKeys.includes(
											field.key,
										)}
										onCheckedChange={(checked) =>
											setSettings((current) => ({
												...current,
												confirmation: {
													editableFieldKeys:
														checked === true
															? [
																	...current
																		.confirmation
																		.editableFieldKeys,
																	field.key,
																]
															: current.confirmation.editableFieldKeys.filter(
																	(key) =>
																		key !==
																		field.key,
																),
												},
											}))
										}
									/>
									<Label
										htmlFor={`confirmation-field-${field.key}`}
										className="text-sm font-normal"
									>
										{field.label}
									</Label>
								</div>
							))}
						</div>
					)}
					<Alert>
						<Info />
						<AlertDescription>
							Perguntas ainda não respondidas permanecem
							disponíveis para preenchimento, mesmo que não
							estejam mais listadas. Isso é especialmente
							importante para campos obrigatórios adicionados após
							a inscrição, cuja ausência de resposta impediria a
							emissão.
						</AlertDescription>
					</Alert>
				</div>
			</Section>

			<Section
				title="Papéis por tipo de atividade"
				description="Termo neutro usado em {{role}} e gênero gramatical para {{do_da}}, {{no_na}} e {{realizado}}."
			>
				<div className="grid gap-3 sm:grid-cols-2">
					{(
						Object.entries(settings.roleMap) as Array<
							[
								keyof typeof settings.roleMap,
								{ role: string; gender: "m" | "f" },
							]
						>
					).map(([category, value]) => (
						<div
							key={category}
							className="grid grid-cols-1 gap-2 rounded-md border p-3 xl:grid-cols-2"
						>
							<Field label={category}>
								<Input
									value={value.role}
									onChange={(event) =>
										setSettings((current) => ({
											...current,
											roleMap: {
												...current.roleMap,
												[category]: {
													...value,
													role: event.target.value,
												},
											},
										}))
									}
								/>
							</Field>
							<Field label="Gênero">
								<Select
									value={value.gender}
									onValueChange={(gender) =>
										setSettings((current) => ({
											...current,
											roleMap: {
												...current.roleMap,
												[category]: {
													...value,
													gender: gender as "m" | "f",
												},
											},
										}))
									}
								>
									<SelectTrigger className="text-sm">
										<SelectValue />
									</SelectTrigger>
									<SelectContent>
										<SelectItem value="m">
											masc. (do/no/realizado)
										</SelectItem>
										<SelectItem value="f">
											fem. (da/na/realizada)
										</SelectItem>
									</SelectContent>
								</Select>
							</Field>
						</div>
					))}
				</div>
			</Section>

			{/*
			 * Barra presa no rodapé da janela: o formulário é longo e o botão
			 * no fim da página saía de vista — trocar uma regra, subir para
			 * conferir outra e sair sem salvar era fácil. `sticky bottom-0`
			 * mantém a ação à vista durante a rolagem e volta ao fluxo do
			 * documento no fim do conteúdo.
			 */}
			<div className="bg-background/95 border-border supports-backdrop-filter:bg-background/80 sticky bottom-0 z-20 -mx-2 flex flex-wrap items-center justify-between gap-3 border-t px-2 pt-3 pb-4 backdrop-blur sm:-mx-4 sm:px-4">
				<p className="text-muted-foreground text-xs" aria-live="polite">
					{dirty
						? "Você tem alterações não salvas."
						: "Tudo salvo até aqui."}
				</p>
				<Button
					// Nada mudou, nada a salvar: o botão desligado é o que
					// confirma que a página já está salva.
					disabled={save.isPending || !dirty}
					onClick={() => save.mutate({ projectId, settings })}
					className="ml-auto"
				>
					{save.isPending ? "Salvando…" : "Salvar configurações"}
				</Button>
			</div>
		</div>
	);
}
