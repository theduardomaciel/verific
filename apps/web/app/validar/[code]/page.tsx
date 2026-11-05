import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";

import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

import {
	formatDateRange,
	formatWorkloadMinutes,
} from "@verific/api/certificates/format";
import { checkVerificationRateLimit } from "@verific/api/certificates/rate-limit";
import { DEFAULT_TIME_ZONE, formatInstant } from "@verific/drizzle/time";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

import { getPublicCertificate } from "@/lib/data";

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

export default async function ValidateResultPage({
	params,
}: {
	params: Promise<{ code: string }>;
}) {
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
