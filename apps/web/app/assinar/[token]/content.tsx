"use client";

import { useCallback, useId, useRef, useState } from "react";

import { OctagonX, ShieldCheck, TimerOff } from "lucide-react";
import { toast } from "sonner";

import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

import { SignatureHandoffQr } from "@/components/certificates/signature-handoff-qr";
import {
	SignaturePadInput,
	useTypedSignature,
	type SignaturePadHandle,
} from "@/components/certificates/signature-pad";

import { trpc } from "@/lib/trpc/react";

/**
 * Página pública de assinatura.
 *
 * Não há sessão: cada passo revalida o token, e o que libera o formulário é o
 * estado do pedido (`authenticated`), não um cookie. O fluxo é
 * identidade → código → assinatura, e o QR aparece como atalho para terminar
 * no celular.
 */

interface SigningContentProps {
	token: string;
}

export function SigningContent({ token }: SigningContentProps) {
	const view = trpc.getSigningView.useQuery({ token });
	// Precisa ficar aqui, acima dos retornos: `useState` é chamado sempre.
	const [codeSentTo, setCodeSentTo] = useState<string | null>(null);
	// Enquanto a sessão está no celular, este aparelho não pede código.
	const [handedOff, setHandedOff] = useState(false);

	if (view.isPending) {
		return (
			<SigningShell title="Carregando o convite…">{null}</SigningShell>
		);
	}
	if (view.isError || !view.data) {
		return (
			<SigningShell title="Não foi possível abrir o convite">
				<Alert variant="destructive">
					<AlertTitle>Link inválido</AlertTitle>
					<AlertDescription>
						{view.error?.message ??
							"Confira o e-mail recebido ou peça um novo convite à organização."}
					</AlertDescription>
				</Alert>
			</SigningShell>
		);
	}

	const data = view.data;

	if (data.state === "invalid") {
		return (
			<SigningShell title="Link inválido">
				<Alert variant="destructive">
					<AlertTitle>Este link não abre</AlertTitle>
					<AlertDescription>
						Confira o endereço no e-mail recebido. Se o link foi
						copiado pela metade, ou se a organização cancelou o
						convite, peça um novo.
					</AlertDescription>
				</Alert>
			</SigningShell>
		);
	}

	if (data.state === "expired" || data.state === "revoked") {
		return (
			<SigningShell title={data.eventName}>
				<Alert>
					{data.state === "revoked" ? <OctagonX /> : <TimerOff />}
					<AlertTitle>
						{data.state === "revoked"
							? "Convite cancelado"
							: "Convite expirado"}
					</AlertTitle>
					<AlertDescription>
						{data.state === "revoked"
							? "A organização cancelou este convite de assinatura."
							: "O prazo para assinar terminou. Peça um novo convite à organização do evento."}
					</AlertDescription>
				</Alert>
			</SigningShell>
		);
	}

	if (data.state === "declined") {
		return (
			<SigningShell title={data.eventName}>
				<Alert>
					<AlertTitle>Convite recusado</AlertTitle>
					<AlertDescription>
						{data.declineReason
							? `Motivo registrado: ${data.declineReason}`
							: "Você recusou este convite. Fale com a organização se quiser assinar."}
					</AlertDescription>
				</Alert>
			</SigningShell>
		);
	}

	if (data.state === "signed") {
		return (
			<SigningShell title={data.eventName}>
				<Alert>
					<AlertTitle>Assinatura registrada</AlertTitle>
					<AlertDescription>
						Obrigado. Sua assinatura foi registrada
						{data.signedAt
							? ` em ${formatInstantDateTime(data.signedAt)}`
							: ""}
						. A organização já foi avisada.
					</AlertDescription>
				</Alert>
			</SigningShell>
		);
	}

	return (
		<SigningShell title={data.eventName}>
			<div className="flex flex-col gap-6">
				<InviteSummary data={data} />
				{/*
				 * Depois da passagem para o celular o passo de confirmação
				 * simplesmente não existe: pedir código aqui sobrescreveria o
				 * código que o celular está digitando, e confirmar neste
				 * aparelho fixa a impressão digital dele, derrubando a
				 * assinatura feita lá. O bloco do QR logo abaixo já explica o
				 * que fazer; recarregar a página traz a confirmação de volta.
				 */}
				{data.state === "link" ? (
					handedOff ? null : (
						<IdentityStep
							token={token}
							data={data}
							sentTo={codeSentTo}
							onSent={setCodeSentTo}
						/>
					)
				) : (
					<CaptureStep token={token} data={data} />
				)}
				{/*
				 * A passagem para o celular existe uma vez só, e só antes da
				 * confirmação. Depois dela, reivindicar o QR no celular desarma
				 * a autenticação feita aqui (`claimHandoff` zera
				 * `authenticatedAt`) — oferecer isso a quem já está desenhando
				 * a assinatura seria convidar a pessoa a perder a confirmação
				 * e refazer o código. Com o código já pedido, também some: o
				 * celular precisaria de outro código da mesma caixa, então a
				 * troca de aparelho não economiza nada. Em tela pequena o bloco
				 * não aparece em nenhum caso: não há o que escanear no próprio
				 * celular.
				 */}
				{data.state === "link" && codeSentTo === null ? (
					<div className="hidden flex-col gap-6 md:flex">
						<Separator />
						<ContinueOnPhone
							token={token}
							onClaimedChange={setHandedOff}
						/>
					</div>
				) : null}
			</div>
		</SigningShell>
	);
}

function SigningShell({
	title,
	children,
}: {
	title: string;
	children: React.ReactNode;
}) {
	return (
		<div className="container-d py-container-v flex min-h-dvh items-start justify-center">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<CardTitle className="text-xl">
						Assinatura de certificados
					</CardTitle>
					{title ? (
						<p className="text-muted-foreground text-sm">{title}</p>
					) : null}
				</CardHeader>
				<CardContent>{children}</CardContent>
			</Card>
		</div>
	);
}

interface ViewData {
	signerName: string;
	signerTitle: string | null;
	signerRole: string | null;
	emailMasked: string;
	cpfMasked: string | null;
	eventName: string;
	expiresAt: string | null;
}

function InviteSummary({ data }: { data: ViewData }) {
	return (
		<div className="flex flex-col gap-3">
			<p className="text-sm">
				Olá, <strong>{data.signerName}</strong>. A organização de{" "}
				<strong>{data.eventName}</strong> pediu sua assinatura nos
				certificados do evento.
			</p>
			<dl className="grid gap-3 rounded-md border p-4 text-sm sm:grid-cols-2">
				<Field label="E-mail do convite" value={data.emailMasked} />
				{data.signerRole ? (
					<Field label="Função" value={data.signerRole} />
				) : null}
				{data.signerTitle ? (
					<Field label="Cargo" value={data.signerTitle} />
				) : null}
				{data.cpfMasked ? (
					<Field label="CPF informado" value={data.cpfMasked} />
				) : null}
				{data.expiresAt ? (
					<Field
						label="Prazo"
						value={formatInstantDateTime(data.expiresAt)}
					/>
				) : null}
			</dl>
			<Alert>
				<ShieldCheck />
				<AlertTitle>Este link é pessoal e intransferível</AlertTitle>
				<AlertDescription>
					Não compartilhe este convite com ninguém. Ele é válido
					apenas para o proprietário do e-mail ao qual foi enviado, e
					a assinatura será registrada com o seu nome.
				</AlertDescription>
			</Alert>
		</div>
	);
}

function Field({ label, value }: { label: string; value: string }) {
	return (
		<div className="flex flex-col gap-0.5">
			<dt className="text-muted-foreground text-xs tracking-wide uppercase">
				{label}
			</dt>
			<dd className="text-sm font-medium">{value}</dd>
		</div>
	);
}

/**
 * Passo 1: provar que a caixa de e-mail do convite está em suas mãos.
 *
 * `sentTo` mora na página porque a escolha entre este aparelho e o celular
 * deixa de existir assim que o código é pedido: o celular precisaria de outro
 * código da mesma caixa, então o atalho do QR some enquanto a pessoa confirma.
 */
function IdentityStep({
	token,
	data,
	sentTo,
	onSent,
}: {
	token: string;
	data: ViewData;
	sentTo: string | null;
	onSent: (emailMasked: string) => void;
}) {
	const utils = trpc.useUtils();
	const request = trpc.requestSignatureOtp.useMutation({
		onSuccess: async (result) => {
			onSent(result.emailMasked);
			await utils.getSigningView.invalidate({ token });
			toast.success("Enviamos um código para o e-mail do convite.");
		},
		onError: (error) => toast.error(error.message),
	});

	return (
		<div className="flex flex-col gap-4">
			<div>
				<h2 className="text-base font-semibold">Confirme que é você</h2>
				<p className="text-muted-foreground text-sm">
					Vamos enviar um código de 6 dígitos para{" "}
					<strong>{data.emailMasked}</strong>.
				</p>
			</div>
			<Button
				type="button"
				onClick={() => request.mutate({ token })}
				disabled={request.isPending}
			>
				{request.isPending
					? "Enviando…"
					: sentTo
						? "Reenviar código"
						: "Receber código por e-mail"}
			</Button>
			{sentTo ? <OtpForm token={token} emailMasked={sentTo} /> : null}
		</div>
	);
}

function OtpForm({ token }: { token: string; emailMasked: string }) {
	const utils = trpc.useUtils();
	const [code, setCode] = useState("");
	const codeId = useId();
	const verify = trpc.verifySignatureOtp.useMutation({
		onSuccess: async () => {
			await utils.getSigningView.invalidate({ token });
			toast.success("Confirmado. Agora assine abaixo.");
		},
		onError: (error) => toast.error(error.message),
	});

	return (
		<form
			className="flex flex-col gap-3 rounded-md border p-4"
			onSubmit={(event) => {
				event.preventDefault();
				verify.mutate({ token, code });
			}}
		>
			<Label htmlFor={codeId}>Código de confirmação</Label>
			<Input
				id={codeId}
				inputMode="numeric"
				autoComplete="one-time-code"
				placeholder="000000"
				maxLength={6}
				value={code}
				onChange={(event) =>
					setCode(event.target.value.replace(/\D/g, "").slice(0, 6))
				}
				disabled={verify.isPending}
			/>
			<Button
				type="submit"
				disabled={code.length !== 6 || verify.isPending}
			>
				{verify.isPending ? "Conferindo…" : "Confirmar código"}
			</Button>
			<p className="text-muted-foreground text-xs">
				O código é válido por poucos minutos. Se expirar, solicite
				outro.
			</p>
		</form>
	);
}

/**
 * Passo 2: a assinatura em si.
 *
 * Três caminhos para o mesmo PNG: desenhar, digitar o nome ou enviar uma
 * imagem. O desenho é o único que não funciona por teclado, então os outros
 * dois existem ao lado dele — não escondidos atrás de um menu.
 */
function CaptureStep({ token, data }: { token: string; data: ViewData }) {
	const utils = trpc.useUtils();
	const padRef = useRef<SignaturePadHandle | null>(null);
	const renderTyped = useTypedSignature();
	const [uploadDataUrl, setUploadDataUrl] = useState<string | null>(null);
	const [typedName, setTypedName] = useState("");
	const [consent, setConsent] = useState(false);
	const [error, setError] = useState<string | null>(null);
	const typedId = useId();
	const uploadId = useId();
	const consentId = useId();

	const registerHandle = useCallback((handle: SignaturePadHandle | null) => {
		padRef.current = handle;
	}, []);

	const submit = trpc.submitSignature.useMutation({
		onSuccess: async () => {
			await utils.getSigningView.invalidate({ token });
			toast.success("Assinatura registrada.");
		},
		onError: (mutationError) => {
			setError(mutationError.message);
			toast.error(mutationError.message);
			// A confirmação pode ter sido desarmada (outro aparelho): revalida
			// para o formulário voltar ao passo do código em vez de insistir.
			void utils.getSigningView.invalidate({ token });
		},
	});

	const canSubmit = consent && !submit.isPending;

	function currentImage(): string | null {
		return (
			padRef.current?.toDataUrl() ??
			uploadDataUrl ??
			renderTyped(typedName)
		);
	}

	async function handleFile(file: File | null) {
		setError(null);
		setUploadDataUrl(null);
		if (!file) return;
		if (!/^image\/(png|jpeg)$/.test(file.type)) {
			setError("Envie uma imagem PNG ou JPEG com a sua assinatura.");
			return;
		}
		if (file.size > 4 * 1024 * 1024) {
			setError("A imagem é grande demais (limite de 4 MB).");
			return;
		}
		try {
			setUploadDataUrl(await readFileAsDataUrl(file));
		} catch {
			setError("Não foi possível ler a imagem. Tente outro arquivo.");
		}
	}

	return (
		<form
			className="flex flex-col gap-6"
			onSubmit={(event) => {
				event.preventDefault();
				const image = currentImage();
				if (!image) {
					setError("Desenhe, digite seu nome ou envie uma imagem.");
					return;
				}
				setError(null);
				submit.mutate({ token, imageDataUrl: image, consent: true });
			}}
		>
			<SignaturePadInput
				disabled={submit.isPending}
				registerHandle={registerHandle}
			/>

			<div className="grid gap-4 sm:grid-cols-2">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor={typedId}>Ou digite seu nome</Label>
					<Input
						id={typedId}
						value={typedName}
						placeholder={data.signerName}
						maxLength={60}
						disabled={submit.isPending}
						onChange={(event) => setTypedName(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor={uploadId}>Ou envie uma imagem</Label>
					<Input
						id={uploadId}
						type="file"
						accept="image/png,image/jpeg"
						disabled={submit.isPending}
						onChange={(event) =>
							void handleFile(event.target.files?.[0] ?? null)
						}
					/>
				</div>
			</div>

			<div className="flex items-start gap-2">
				<Checkbox
					id={consentId}
					aria-labelledby={`${consentId}-text`}
					checked={consent}
					disabled={submit.isPending}
					onCheckedChange={(checked) => setConsent(checked === true)}
					className="mt-1"
				/>
				<Label
					id={`${consentId}-text`}
					htmlFor={consentId}
					className="text-sm leading-relaxed font-normal"
				>
					Declaro que sou <strong>{data.signerName}</strong> e que
					assino voluntariamente os certificados de{" "}
					<strong>{data.eventName}</strong>. Tenho ciência de que se
					trata de uma assinatura eletrônica e de que ficam
					registrados a data, a hora, o endereço IP e o navegador
					utilizados, além do código de confirmação enviado por
					e-mail.
				</Label>
			</div>

			{error ? (
				<Alert variant="destructive">
					<AlertTitle>Não foi possível enviar</AlertTitle>
					<AlertDescription>{error}</AlertDescription>
				</Alert>
			) : null}

			<Button type="submit" disabled={!canSubmit}>
				{submit.isPending ? "Enviando…" : "Assinar certificados"}
			</Button>
		</form>
	);
}

/**
 * Atalho para terminar no celular.
 *
 * Um bloco só, montado pela página: quando aparecia também dentro do passo do
 * código, a mesma instrução e o mesmo QR surgiam duas vezes na mesma tela.
 */
function ContinueOnPhone({
	token,
	onClaimedChange,
}: {
	token: string;
	onClaimedChange: (claimed: boolean) => void;
}) {
	const [handoff, setHandoff] = useState<{
		code: string;
		handoffId: string;
		deviceSecret: string;
	} | null>(null);
	const create = trpc.createSignatureHandoff.useMutation({
		onSuccess: (created) =>
			setHandoff({
				code: created.code,
				handoffId: created.handoffId,
				deviceSecret: created.deviceSecret,
			}),
		onError: (error) => toast.error(error.message),
	});

	return (
		<div className="flex flex-col gap-3">
			<div>
				<h2 className="text-base font-semibold">
					Prefere assinar no celular?
				</h2>
				<p className="text-muted-foreground text-sm">
					Aponte a câmera do celular para o código. A confirmação
					continua sendo feita no celular, com o código enviado por
					e-mail: o QR code apenas leva o convite para lá.
				</p>
			</div>
			{handoff ? (
				<SignatureHandoffQr
					code={handoff.code}
					handoffId={handoff.handoffId}
					deviceSecret={handoff.deviceSecret}
					ttlSeconds={120}
					onRestart={() => {
						setHandoff(null);
						create.mutate({ token });
					}}
					onClaimedChange={onClaimedChange}
				/>
			) : (
				<Button
					type="button"
					variant="outline"
					onClick={() => create.mutate({ token })}
					disabled={create.isPending}
				>
					{create.isPending ? "Preparando…" : "Gerar QR code"}
				</Button>
			)}
		</div>
	);
}

function readFileAsDataUrl(file: File): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			const result = reader.result;
			if (typeof result === "string") resolve(result);
			else reject(new Error("Não foi possível ler a imagem."));
		};
		reader.onerror = () => reject(reader.error);
		reader.readAsDataURL(file);
	});
}

function formatInstantDateTime(iso: string): string {
	const date = new Date(iso);
	if (Number.isNaN(date.getTime())) return iso;
	return formatInstant(date, DEFAULT_TIME_ZONE, {
		dateStyle: "short",
		timeStyle: "short",
	});
}
