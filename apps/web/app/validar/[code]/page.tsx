import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { Suspense } from "react";

import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

import {
	formatDateRange,
	formatWorkloadMinutes,
} from "@verific/api/certificates/format";
import { checkVerificationRateLimit } from "@verific/api/certificates/rate-limit";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { getPublicCertificate } from "@/lib/data";

import { SealSection } from "./seal-section";
import { ValidateResultSkeleton } from "./skeleton";

export const metadata: Metadata = {
	title: "Resultado da verificação",
	robots: { index: false, follow: false },
};

function Field({ label, value }: { label: string; value: React.ReactNode }) {
	return (
		<div className="flex flex-col gap-0.5">
			<span className="text-muted-foreground text-xs tracking-wide uppercase">
				{label}
			</span>
			<span className="text-sm font-medium">{value}</span>
		</div>
	);
}

/**
 * `params`, `headers()` e o certificado são dados de requisição: lidos fora
 * de `<Suspense>` eles prendem o App Shell e bloqueiam a navegação
 * (`blocking-prerender-runtime`). O loader abaixo carrega dentro da
 * fronteira e o card entra por streaming.
 */
export default function ValidateResultPage({
	params,
}: PageProps<"/validar/[code]">) {
	return (
		<Suspense fallback={<ValidateResultSkeleton />}>
			<ValidateResultLoader params={params} />
		</Suspense>
	);
}

async function ValidateResultLoader({
	params,
}: Pick<PageProps<"/validar/[code]">, "params">) {
	const { code } = await params;
	const headerList = await headers();
	const ip =
		headerList.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
	const rate = await checkVerificationRateLimit(`verify:${ip}`);
	if (!rate.success) {
		return (
			<main className="container-p flex min-h-dvh w-full items-center justify-center py-16">
				<Card className="w-full max-w-xl">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<AlertTriangle className="h-5 w-5 text-amber-600" />
							Muitas tentativas
						</CardTitle>
					</CardHeader>
					<CardContent className="text-muted-foreground flex flex-col gap-4 text-sm">
						<p>
							Aguarde alguns instantes antes de verificar outro
							código.
						</p>
						<Link
							className="text-primary underline"
							href="/validar"
						>
							Voltar
						</Link>
					</CardContent>
				</Card>
			</main>
		);
	}
	const result = await getPublicCertificate(code);

	if (result.status === "invalid") {
		return (
			<main className="container-p flex min-h-dvh w-full items-center justify-center py-16">
				<Card className="w-full max-w-xl">
					<CardHeader>
						<CardTitle className="flex items-center gap-2">
							<XCircle className="text-destructive h-5 w-5" />
							Código não encontrado
						</CardTitle>
					</CardHeader>
					<CardContent className="text-muted-foreground flex flex-col gap-4 text-sm">
						<p>
							Não foi possível validar este código. Confira os
							caracteres e tente novamente.
						</p>
						<Link
							className="text-primary underline"
							href="/validar"
						>
							Digitar outro código
						</Link>
					</CardContent>
				</Card>
			</main>
		);
	}

	const valid = result.status === "valid";
	const superseded = result.status === "superseded";

	return (
		<main className="container-p flex min-h-dvh w-full items-center justify-center py-16">
			<Card className="w-full max-w-2xl">
				<CardHeader>
					<CardTitle className="flex items-center gap-2">
						{valid ? (
							<CheckCircle2 className="h-5 w-5 text-emerald-600" />
						) : superseded ? (
							<AlertTriangle className="h-5 w-5 text-amber-600" />
						) : (
							<XCircle className="text-destructive h-5 w-5" />
						)}
						{valid
							? "Certificado válido"
							: superseded
								? "Certificado substituído"
								: "Certificado revogado"}
					</CardTitle>
				</CardHeader>
				<CardContent className="flex flex-col gap-6">
					{superseded && result.supersededByCode ? (
						<p className="text-sm">
							Este certificado foi substituído.{" "}
							<Link
								className="text-primary underline"
								href={`/validar/${result.supersededByCode}`}
							>
								Ver o certificado atual
							</Link>
							.
						</p>
					) : null}

					<div className="grid gap-4 sm:grid-cols-2">
						<Field label="Código" value={result.code} />
						<Field label="Titular" value={result.holderName} />
						<Field label="Evento" value={result.event.name} />
						<Field
							label="Período"
							value={formatDateRange(
								result.event.startDate,
								result.event.endDate,
								DEFAULT_TIME_ZONE,
							)}
						/>
						<Field
							label="Função"
							value={result.roleLabel || "Participante"}
						/>
						{result.activityTitle ? (
							<Field
								label="Atividade"
								value={result.activityTitle}
							/>
						) : null}
						<Field
							label="Carga horária"
							value={formatWorkloadMinutes(
								result.workloadMinutes,
							)}
						/>
						{result.workload &&
						(result.workload.relationship === "part" ||
							result.workload.relationship === "additional") ? (
							<Field
								label="Carga horária oficial do evento"
								value={formatWorkloadMinutes(
									result.workload.officialMinutes,
								)}
							/>
						) : null}
						<Field
							label="Emissão"
							value={formatInstant(
								result.issuedAt,
								DEFAULT_TIME_ZONE,
								{
									day: "2-digit",
									month: "long",
									year: "numeric",
								},
							)}
						/>
						<Field
							label="Instituição"
							value={result.event.institution || "—"}
						/>
					</div>

					{result.workload?.relationship === "part" &&
					result.workload.officialCertificateCode ? (
						<Alert className="border-warning/30 bg-warning/5 [&>svg]:text-warning">
							<AlertTriangle />
							<AlertTitle className="font-bold">
								Cargas que se sobrepõem
							</AlertTitle>
							<AlertDescription className="block">
								Este documento comprova{" "}
								<strong>
									{formatWorkloadMinutes(
										result.workloadMinutes,
									)}
								</strong>{" "}
								{` `}
								{result.activityTitle ? (
									<>
										da atividade “
										<i>{result.activityTitle}</i> ”
									</>
								) : (
									""
								)}
								, já incluídas nas{" "}
								<strong>
									{formatWorkloadMinutes(
										result.workload.officialMinutes,
									)}
								</strong>{" "}
								do total do evento. A mesma carga aparece nos
								dois documentos. <br />
								<Link
									className="text-primary underline"
									href={`/validar/${result.workload.officialCertificateCode}`}
								>
									Ver total do evento
								</Link>
							</AlertDescription>
						</Alert>
					) : null}
					{result.workload?.relationship === "additional" ? (
						<Alert className="border-warning/30 bg-warning/5 [&>svg]:text-warning">
							<AlertTriangle />
							<AlertTitle>
								Carga fora do total do evento
							</AlertTitle>
							<AlertDescription>
								Esta atividade não consta no total do evento. A
								carga oficial do evento é de{" "}
								{formatWorkloadMinutes(
									result.workload.officialMinutes,
								)}
								. Este documento não deve ser somado ao total do
								evento.
							</AlertDescription>
						</Alert>
					) : null}

					{Object.keys(result.formFields).length > 0 ? (
						<div className="grid gap-4 border-t pt-4 sm:grid-cols-2">
							{Object.entries(result.formFields).map(
								([key, field]) => (
									<Field
										key={key}
										label={field.label}
										value={field.value}
									/>
								),
							)}
						</div>
					) : null}

					<SealSection seal={result.seal} />

					<Link
						className="text-primary text-sm underline"
						href="/validar"
					>
						Verificar outro código
					</Link>
				</CardContent>
			</Card>
		</main>
	);
}
