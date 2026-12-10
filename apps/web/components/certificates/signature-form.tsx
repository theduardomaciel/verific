"use client";

import { useEffect, useId, useRef, useState } from "react";

import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { FileUpload } from "@/components/ui/file-upload";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { compressImageToBudget } from "@/lib/images/optimization";
import { trpc } from "@/lib/trpc/react";
import {
	describeUpload,
	formatBytes,
	maxSourceUploadBytes,
	uploadAccept,
} from "@/lib/uploads/rules";
import { usePresignedUpload } from "@/lib/uploads/use-presigned-upload";

interface SignatureFormProps {
	projectId: string;
	onCreated?: () => void;
}

/**
 * Criação de assinatura (nome + cargo + PNG). Compartilhada entre a
 * biblioteca de assinaturas e o editor de modelos de certificado.
 */
export function SignatureForm({ projectId, onCreated }: SignatureFormProps) {
	const utils = trpc.useUtils();
	const create = trpc.createSignature.useMutation();
	const upload = usePresignedUpload();
	const uid = useId();
	const nameId = `${uid}-name`;
	const titleId = `${uid}-title`;

	const [name, setName] = useState("");
	const [title, setTitle] = useState("");
	const [file, setFile] = useState<File | null>(null);
	const [previewUrl, setPreviewUrl] = useState<string | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [warning, setWarning] = useState<string | null>(null);
	const [preparing, setPreparing] = useState(false);
	const previewRef = useRef<string | null>(null);
	const maxBytes = maxSourceUploadBytes("signature-artwork");
	// Mesma margem do restante do upload: 2 MiB no servidor podem ser
	// 2 MB decimais no bucket.
	const budget = maxBytes ? Math.floor(maxBytes * 0.95) : null;

	useEffect(
		() => () => {
			if (previewRef.current) URL.revokeObjectURL(previewRef.current);
		},
		[],
	);

	function selectFile(next: File | null) {
		if (previewRef.current) URL.revokeObjectURL(previewRef.current);
		const url = next ? URL.createObjectURL(next) : null;
		previewRef.current = url;
		setPreviewUrl(url);
		setFile(next);
	}

	const busy = upload.busy || create.isPending || preparing;
	const canSave = Boolean(name.trim() && file) && !busy;

	async function handleSave() {
		if (!name.trim() || !file) {
			toast.error("Informe o nome e selecione um PNG.");
			return;
		}
		if (file.type && file.type !== "image/png") {
			setError("Envie um PNG com fundo transparente.");
			return;
		}
		setError(null);
		try {
			let blob: Blob = file;
			let optimizedFrom: number | null = null;
			if (budget && file.size > budget) {
				setPreparing(true);
				const compressed = await compressImageToBudget(file, {
					maxBytes: budget,
					mode: "png",
					minSide: 512,
				}).finally(() => setPreparing(false));
				if (!compressed) {
					setError(
						`Não foi possível reduzir o PNG para ${formatBytes(budget)}. Envie um arquivo menor.`,
					);
					return;
				}
				optimizedFrom = file.size;
				blob = compressed.blob;
			}

			let result = await upload.upload({
				purpose: "signature-artwork",
				projectId,
				blob,
				contentType: "image/png",
			});
			let retries = 0;
			while (result.tooLarge && retries < 2) {
				optimizedFrom ??= file.size;
				const target = Math.max(
					256 * 1024,
					Math.floor(blob.size * (retries === 0 ? 0.8 : 0.5)),
				);
				setPreparing(true);
				const compressed = await compressImageToBudget(blob, {
					maxBytes: target,
					mode: "png",
					minSide: 384,
				}).finally(() => setPreparing(false));
				if (!compressed) break;
				blob = compressed.blob;
				retries += 1;
				result = await upload.upload({
					purpose: "signature-artwork",
					projectId,
					blob,
					contentType: "image/png",
				});
			}
			if (result.aborted) return;
			if (!result.url) {
				setError(
					result.tooLarge
						? `O armazenamento recusou o PNG por tamanho (${formatBytes(blob.size)}). Reduza e tente novamente.`
						: result.error,
				);
				return;
			}
			await create.mutateAsync({
				projectId,
				name: name.trim(),
				title: title.trim() || undefined,
				imageUrl: result.url,
			});
			await utils.listSignatures.invalidate();
			toast.success(
				optimizedFrom
					? `Assinatura salva (${formatBytes(optimizedFrom)} → ${formatBytes(blob.size)}).`
					: "Assinatura salva na biblioteca.",
			);
			setName("");
			setTitle("");
			setWarning(null);
			selectFile(null);
			onCreated?.();
		} catch (saveError) {
			setError(
				saveError instanceof Error
					? saveError.message
					: "Falha ao salvar a assinatura.",
			);
		} finally {
			setPreparing(false);
		}
	}

	const current = file
		? {
				name: file.name,
				meta: `PNG · ${formatBytes(file.size)}`,
				href: previewUrl ?? undefined,
				preview: previewUrl ? (
					// oxlint-disable-next-line next/no-img-element -- prévia local (blob:)
					<img
						src={previewUrl}
						alt="Prévia da assinatura"
						className="h-full w-full bg-white object-contain p-2"
					/>
				) : null,
			}
		: null;

	return (
		<div className="flex flex-col gap-3">
			<div className="grid gap-2 sm:grid-cols-2">
				<div className="flex flex-col gap-1.5">
					<Label htmlFor={nameId}>Nome</Label>
					<Input
						id={nameId}
						placeholder="Ex.: Profa. Ana"
						value={name}
						disabled={busy}
						onChange={(event) => setName(event.target.value)}
					/>
				</div>
				<div className="flex flex-col gap-1.5">
					<Label htmlFor={titleId}>Cargo (opcional)</Label>
					<Input
						id={titleId}
						placeholder="Ex.: Coordenação"
						value={title}
						disabled={busy}
						onChange={(event) => setTitle(event.target.value)}
					/>
				</div>
			</div>
			<FileUpload
				value={current}
				accept={uploadAccept("signature-artwork")}
				description={describeUpload("signature-artwork")}
				note="Fundo transparente; ela entra como imagem no modelo."
				emptyTitle="Envie o PNG da assinatura"
				disabled={busy}
				busy={busy}
				busyLabel={
					preparing
						? "Otimizando…"
						: create.isPending
							? "Salvando…"
							: "Enviando…"
				}
				progress={upload.progress}
				error={error}
				warning={warning}
				variant="large"
				aspectClassName="aspect-[3/1] max-h-40 bg-white"
				replaceLabel="Trocar PNG"
				removeLabel="Remover"
				onFiles={(files) => {
					const next = files[0] ?? null;
					setError(null);
					if (next && maxBytes && next.size > maxBytes * 5) {
						setWarning(null);
						setError(
							`PNG com ${formatBytes(next.size)} — muito acima do limite de ${formatBytes(maxBytes)}. Reduza antes de enviar.`,
						);
						return;
					}
					setWarning(
						next && budget && next.size > budget
							? `PNG com ${formatBytes(next.size)} — será otimizado para até ${formatBytes(maxBytes ?? budget)} ao salvar.`
							: null,
					);
					selectFile(next);
				}}
				onRemove={() => {
					setWarning(null);
					selectFile(null);
				}}
				onCancel={upload.busy ? upload.cancel : undefined}
				onError={(message) => setError(message || null)}
			/>
			<div>
				<Button
					type="button"
					onClick={() => void handleSave()}
					disabled={!canSave}
				>
					{preparing
						? "Otimizando…"
						: create.isPending
							? "Salvando…"
							: "Salvar assinatura"}
				</Button>
			</div>
		</div>
	);
}
