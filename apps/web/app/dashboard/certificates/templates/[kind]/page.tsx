"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";

import {
	Braces,
	CopyPlus,
	Eye,
	EyeOff,
	Hash,
	Image as ImageIcon,
	Lock,
	QrCode,
	Trash2,
	Type,
	Unlock,
} from "lucide-react";
import { toast } from "sonner";

import { alignRects, type AlignAxis } from "@verific/document-editor";
import {
	DEFAULT_VERIFICATION_MESSAGE,
	parseCertificateTemplateLayout,
	type CertificateTemplateElement,
	type CertificateTemplateLayout,
} from "@verific/drizzle/certificate-template";
import type { FontCatalogEntry } from "@verific/fonts";
import { getCatalog } from "@verific/fonts/catalog";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InfoTip } from "@/components/ui/info-tip";
import { Label } from "@/components/ui/label";
import { NumberField } from "@/components/ui/number-field";
import {
	Select,
	SelectContent,
	SelectItem,
	SelectTrigger,
	SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";

import { CertificateGuideDialog } from "@/components/certificates/certificate-guide-dialog";
import { useDashboard } from "@/components/dashboard/dashboard-context";
import { FontFamilyPicker } from "@/components/fonts/font-family-picker";
import { ColorPicker } from "@/components/pickers/color-picker";
import { certificateWarnings } from "@/components/template-editor/certificate-warnings";
import { InlineTextEditor } from "@/components/template-editor/inline-text-editor";
import { KeybindingsDialog } from "@/components/template-editor/keybindings-dialog";
import { MultiSelectionPanel } from "@/components/template-editor/multi-selection-panel";
import { RichTextEditor } from "@/components/template-editor/rich-text-editor";
import { SelectionContextMenu } from "@/components/template-editor/selection-context-menu";
import { EditorToolbar } from "@/components/template-editor/toolbar";
import { useAutosave } from "@/components/template-editor/use-autosave";
import { useEditorClipboard } from "@/components/template-editor/use-editor-clipboard";
import { useEditorSelection } from "@/components/template-editor/use-editor-selection";
import { useEditorShortcuts } from "@/components/template-editor/use-editor-shortcuts";
import { useHistoryDraft } from "@/components/template-editor/use-history-draft";

import { certificateOverlayGeometry } from "@/lib/certificates/canvas-geometry";
import { trpc } from "@/lib/trpc/react";

import { CertificateCanvas } from "./canvas";

type Kind = "participant" | "monitor" | "speaker";

function isKind(value: string): value is Kind {
	return (
		value === "participant" || value === "monitor" || value === "speaker"
	);
}

const KIND_LABEL: Record<Kind, string> = {
	participant: "Participação",
	monitor: "Monitoria",
	speaker: "Palestra",
};

const WEIGHT_LABELS: Record<number, string> = {
	100: "Thin",
	200: "ExtraLight",
	300: "Light",
	400: "Regular",
	500: "Medium",
	600: "SemiBold",
	700: "Bold",
	800: "ExtraBold",
	900: "Black",
};

const FONT_SIZE_SUGGESTIONS = [
	8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 56, 64, 72, 96,
];
const LINE_HEIGHT_SUGGESTIONS = [1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.8, 2];
const MAX_LINES_SUGGESTIONS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24];

const NEUTRAL_TEXT_COLORS = new Set(["#111111", "#000000", "#ffffff"]);

async function imageLuminance(source: Blob): Promise<number | null> {
	const url = URL.createObjectURL(source);
	try {
		const image = new Image();
		image.src = url;
		await image.decode();
		const canvas = document.createElement("canvas");
		canvas.width = 32;
		canvas.height = 32;
		const context = canvas.getContext("2d", { willReadFrequently: true });
		if (!context) return null;
		context.drawImage(image, 0, 0, 32, 32);
		const { data } = context.getImageData(0, 0, 32, 32);
		let total = 0;
		for (let index = 0; index < data.length; index += 4) {
			const r = (data[index] ?? 0) / 255;
			const g = (data[index + 1] ?? 0) / 255;
			const b = (data[index + 2] ?? 0) / 255;
			total += 0.2126 * r + 0.7152 * g + 0.0722 * b;
		}
		return total / (data.length / 4);
	} catch {
		return null;
	} finally {
		URL.revokeObjectURL(url);
	}
}

const BUILTIN_FIELDS = [
	{ key: "participant_name", label: "Nome do participante" },
	{ key: "event_name", label: "Nome do evento" },
	{ key: "workload", label: "Carga horária" },
	{ key: "date_range", label: "Período do evento" },
	{ key: "issue_date", label: "Data de emissão" },
	{ key: "code", label: "Código" },
	{ key: "verification_url", label: "URL de verificação" },
	{ key: "activity_title", label: "Título da atividade" },
	{ key: "activity_type", label: "Tipo da atividade" },
	{ key: "activity_date", label: "Data da atividade" },
	{ key: "role", label: "Função" },
	{ key: "institution", label: "Instituição" },
	{ key: "edition", label: "Edição" },
	{ key: "acronym", label: "Sigla" },
	{ key: "modality", label: "Modalidade" },
	{ key: "do_da", label: "do/da (gênero da atividade)" },
	{ key: "no_na", label: "no/na (gênero da atividade)" },
	{ key: "realizado", label: "realizado/realizada" },
];

export default function CertificateTemplatePage() {
	const params = useParams<{ kind: string }>();
	const { projectId } = useDashboard();
	const [scope, setScope] = useState<"event" | "activity">("event");
	const kind = isKind(params.kind) ? params.kind : "participant";

	const query = trpc.getCertificateTemplate.useQuery({
		projectId,
		kind,
		scope,
	});

	if (query.isPending) {
		return (
			<div className="container-d py-container-v flex flex-col gap-4">
				<Skeleton className="h-10 w-64" />
				<Skeleton className="h-96 w-full" />
			</div>
		);
	}

	if (query.isError || !query.data) {
		return (
			<p className="text-muted-foreground container-d py-container-v text-sm">
				Não foi possível carregar o modelo.
			</p>
		);
	}

	return (
		<TemplateForm
			key={`${kind}-${scope}`}
			projectId={projectId}
			kind={kind}
			scope={scope}
			initial={parseCertificateTemplateLayout(query.data.layout)}
			ready={query.data.template?.ready ?? false}
			initialSavedAt={
				query.data.template?.updatedAt
					? new Date(query.data.template.updatedAt)
					: null
			}
			onScopeChange={setScope}
		/>
	);
}

function TemplateForm({
	projectId,
	kind,
	scope,
	initial,
	ready,
	initialSavedAt,
	onScopeChange,
}: {
	projectId: string;
	kind: Kind;
	scope: "event" | "activity";
	initial: CertificateTemplateLayout;
	ready: boolean;
	initialSavedAt: Date | null;
	onScopeChange: (scope: "event" | "activity") => void;
}) {
	const utils = trpc.useUtils();
	const history = useHistoryDraft<CertificateTemplateLayout>(initial);
	const { draft: layout, patch } = history;
	const selection = useEditorSelection(
		layout.elements[0] ? [layout.elements[0].id] : [],
	);
	const { selectedIds, selectedId } = selection;
	const [dirty, setDirty] = useState(false);
	const [revision, setRevision] = useState(0);
	const [showGrid, setShowGrid] = useState(true);
	const [artworkIsDark, setArtworkIsDark] = useState(false);
	const [duplicateSource, setDuplicateSource] = useState("");
	const [editingId, setEditingId] = useState<string | null>(null);
	const revisionRef = useRef(0);

	const fieldOptions = trpc.getCertificateFieldOptions.useQuery({
		projectId,
	});
	const signatures = trpc.listSignatures.useQuery({ projectId });

	const saveMutation = trpc.saveCertificateTemplate.useMutation();
	const requestUpload = trpc.requestImageUpload.useMutation();
	const signatureUpload = trpc.requestImageUpload.useMutation();

	const markSavedRef = useRef<() => void>(() => {});

	const touch = () => {
		revisionRef.current += 1;
		setRevision(revisionRef.current);
		setDirty(true);
	};

	const doSave = async () => {
		const target = revisionRef.current;
		await saveMutation.mutateAsync({
			projectId,
			kind,
			scope,
			layout: history.draft,
		});
		// Só marca limpo se nada mudou durante o salvamento; caso contrário
		// o autosave agenda uma nova rodada.
		if (revisionRef.current === target) setDirty(false);
		markSavedRef.current();
		await utils.getCertificateTemplate.invalidate();
	};

	const saveManual = () => {
		void doSave().catch((error: unknown) =>
			toast.error(
				error instanceof Error ? error.message : "Falha ao salvar.",
			),
		);
	};

	const autosave = useAutosave({
		dirty,
		revision,
		delayMs: 30_000,
		initialSavedAt,
		onSave: doSave,
		onError: (error) =>
			toast.error(error.message || "Falha ao salvar.", {
				id: "cert-save",
			}),
	});
	useEffect(() => {
		markSavedRef.current = autosave.markSaved;
	}, [autosave.markSaved]);

	const preferredTextColor = artworkIsDark ? "#ffffff" : "#111111";

	// Detecta fundo escuro em artes já salvas (quando o CORS permite ler).
	useEffect(() => {
		if (!layout.artworkUrl) return;
		let active = true;
		void fetch(layout.artworkUrl)
			.then((response) => (response.ok ? response.blob() : null))
			.then((blob) => (blob ? imageLuminance(blob) : null))
			.then((luminance) => {
				if (active && luminance !== null) {
					setArtworkIsDark(luminance < 0.5);
				}
			})
			.catch(() => null);
		return () => {
			active = false;
		};
	}, [layout.artworkUrl]);

	const sample = trpc.renderCertificateSample.useMutation({
		onSuccess: downloadSample,
		onError: (error) =>
			toast.error(error.message || "Não foi possível gerar a amostra."),
	});

	const [uploading, setUploading] = useState(false);
	const [signatureName, setSignatureName] = useState("");
	const [signatureTitle, setSignatureTitle] = useState("");
	const createSignature = trpc.createSignature.useMutation({
		onSuccess: async () => {
			setSignatureName("");
			setSignatureTitle("");
			await utils.listSignatures.invalidate();
			toast.success("Assinatura salva na biblioteca.");
		},
		onError: (error) => toast.error(error.message),
	});

	const warnings = useMemo(() => certificateWarnings({ layout }), [layout]);
	const contrastWarnings = useMemo(() => {
		if (!artworkIsDark) return [] as string[];
		return layout.elements
			.filter(
				(element) =>
					element.enabled &&
					(element.type === "text" ||
						element.type === "dynamic_field") &&
					(element.color === "#111111" ||
						element.color === "#000000"),
			)
			.map(
				(element) =>
					`"${element.id}" está com texto escuro sobre uma arte escura — troque para uma cor clara.`,
			);
	}, [artworkIsDark, layout.elements]);
	const allWarnings = useMemo(
		() => [...warnings, ...contrastWarnings],
		[warnings, contrastWarnings],
	);
	const hasVerification = useMemo(
		() =>
			layout.elements.some(
				(element) =>
					element.enabled &&
					(element.type === "verification" ||
						element.type === "qr" ||
						element.type === "verification_code"),
			),
		[layout],
	);

	const markDirty = (
		fn: (draft: CertificateTemplateLayout) => void,
		pushHistory = true,
	) => {
		patch(fn, pushHistory);
		touch();
	};

	const lastTextHistoryRef = useRef<string | null>(null);
	const lastColorHistoryRef = useRef<string | null>(null);
	const textHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);
	const colorHistoryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
		null,
	);

	const updateElement = (
		id: string,
		elementPatch: Partial<CertificateTemplateElement>,
		pushHistory = true,
	) => {
		// Digitação em texto rico: agrupa edições próximas no mesmo passo de
		// histórico, para Ctrl+Z desfazer um trecho em vez de cada tecla.
		let shouldPush = pushHistory;
		if (
			pushHistory &&
			("content" in elementPatch || "message" in elementPatch)
		) {
			shouldPush = lastTextHistoryRef.current !== id;
			lastTextHistoryRef.current = id;
			if (textHistoryTimerRef.current) {
				clearTimeout(textHistoryTimerRef.current);
			}
			textHistoryTimerRef.current = setTimeout(() => {
				lastTextHistoryRef.current = null;
			}, 1500);
		}
		if (pushHistory && "color" in elementPatch) {
			shouldPush = lastColorHistoryRef.current !== id;
			lastColorHistoryRef.current = id;
			if (colorHistoryTimerRef.current) {
				clearTimeout(colorHistoryTimerRef.current);
			}
			colorHistoryTimerRef.current = setTimeout(() => {
				lastColorHistoryRef.current = null;
			}, 1000);
		}
		markDirty((draft) => {
			const target = draft.elements.find((item) => item.id === id);
			if (target) Object.assign(target, elementPatch);
		}, shouldPush);
	};

	const addElement = (type: CertificateTemplateElement["type"]) => {
		const id = crypto.randomUUID();
		const base: CertificateTemplateElement = {
			id,
			type,
			enabled: true,
			locked: false,
			x: 0.1,
			y: 0.1,
			w: type === "image" ? 0.25 : type === "qr" ? 0.0505 : 0.35,
			h: type === "image" ? 0.12 : type === "qr" ? 0.0714 : 0.1,
			align: "left",
			anchor: "top",
			family: "Poppins",
			fontSizePt: type === "dynamic_field" ? 28 : 14,
			minFontSizePt: type === "dynamic_field" ? 16 : 8,
			weight: type === "dynamic_field" ? 700 : 400,
			color: preferredTextColor,
			maxLines: type === "verification_code" ? 1 : null,
			lineHeight: 1.3,
			overflow: "ellipsis",
			boxMode: "fit",
			content:
				type === "text"
					? "Novo texto do certificado — use {{participant_name}} e **{{workload}}**"
					: "",
			field: type === "dynamic_field" ? "participant_name" : undefined,
			message:
				type === "verification"
					? DEFAULT_VERIFICATION_MESSAGE
					: undefined,
			showQr: type === "verification" ? true : undefined,
			showCode: type === "verification" ? true : undefined,
			qrSizeMm: type === "verification" ? 15 : undefined,
			qrCorner: "bottom-right",
		};
		if (type === "verification") {
			base.x = 0.7;
			base.y = 0.06;
			base.w = 0.25;
			base.h = 0.18;
			base.align = "right";
		}
		if (type === "qr") {
			base.x = 0.85;
			base.y = 0.06;
		}
		if (type === "verification_code") {
			base.x = 0.7;
			base.y = 0.14;
			base.w = 0.15;
			base.h = 0.05;
		}
		markDirty((draft) => {
			draft.elements.push(base);
		});
		selection.set([id]);
	};

	const addVerificationMessage = () => {
		const id = crypto.randomUUID();
		markDirty((draft) => {
			draft.elements.push({
				id,
				type: "text",
				enabled: true,
				locked: false,
				x: 0.7,
				y: 0.06,
				w: 0.17,
				h: 0.1,
				align: "left",
				anchor: "top",
				family: "Poppins",
				fontSizePt: 7,
				minFontSizePt: 7,
				weight: 400,
				color: preferredTextColor,
				maxLines: 4,
				lineHeight: 1.3,
				overflow: "ellipsis",
				boxMode: "fit",
				content: DEFAULT_VERIFICATION_MESSAGE,
				qrCorner: "bottom-right",
			});
		});
		selection.set([id]);
	};

	const addSignatureElement = (signature: {
		id: string;
		imageUrl: string;
		name: string;
	}) => {
		const id = crypto.randomUUID();
		markDirty((draft) => {
			draft.elements.push({
				id,
				type: "image",
				enabled: true,
				locked: false,
				x: 0.1,
				y: 0.75,
				w: 0.25,
				h: 0.12,
				align: "left",
				anchor: "top",
				family: "Poppins",
				fontSizePt: 12,
				minFontSizePt: 8,
				weight: 400,
				color: "#111111",
				maxLines: 1,
				lineHeight: 1.3,
				overflow: "ellipsis",
				boxMode: "fit",
				content: "",
				imageUrl: signature.imageUrl,
				signatureId: signature.id,
				qrCorner: "bottom-right",
			});
		});
		selection.set([id]);
		toast.success(`Assinatura de ${signature.name} inserida.`);
	};

	const removeElement = (id: string) => {
		const target = layout.elements.find((item) => item.id === id);
		if (target?.locked) return;
		markDirty((draft) => {
			draft.elements = draft.elements.filter((item) => item.id !== id);
		});
		selection.remove(id);
	};

	const duplicateElement = (id: string) => {
		const source = layout.elements.find((item) => item.id === id);
		if (!source) return;
		const copy: CertificateTemplateElement = {
			...structuredClone(source),
			id: crypto.randomUUID(),
			locked: false,
			x: Math.max(0, Math.min(1 - source.w, source.x + 0.02)),
			y: Math.max(0, Math.min(1 - source.h, source.y + 0.02)),
		};
		markDirty((draft) => {
			draft.elements.push(copy);
		});
		selection.set([copy.id]);
	};

	const clipboard = useEditorClipboard<CertificateTemplateElement>({
		clone: (item) => ({
			...structuredClone(item),
			id: crypto.randomUUID(),
			locked: false,
			x: Math.max(0, Math.min(1 - item.w, item.x + 0.02)),
			y: Math.max(0, Math.min(1 - item.h, item.y + 0.02)),
		}),
		onInsert: (items) => {
			if (items.length === 0) return;
			markDirty((draft) => {
				draft.elements.push(...items);
			});
			selection.set(items.map((item) => item.id));
		},
		onCopy: (count) =>
			toast.success(
				`${count} elemento${count === 1 ? "" : "s"} copiado${count === 1 ? "" : "s"}.`,
			),
	});

	const selectedElements = layout.elements.filter((item) =>
		selectedIds.includes(item.id),
	);

	const copySelection = () => clipboard.copy(selectedElements);
	const pasteClipboard = () => clipboard.paste();
	const duplicateSelection = () => clipboard.duplicate(selectedElements);

	const deleteSelection = () => {
		if (selectedIds.length === 0) return;
		const lockedIds = new Set(
			layout.elements
				.filter((item) => item.locked)
				.map((item) => item.id),
		);
		const ids = new Set(selectedIds.filter((id) => !lockedIds.has(id)));
		if (ids.size === 0) return;
		markDirty((draft) => {
			draft.elements = draft.elements.filter((item) => !ids.has(item.id));
		});
		selection.clear();
	};

	const alignSelected = (axis: AlignAxis) => {
		const lockedIds = new Set(
			layout.elements
				.filter((item) => item.locked)
				.map((item) => item.id),
		);
		const ids = selectedIds.filter((id) => !lockedIds.has(id));
		if (ids.length < 2) return;
		markDirty((draft) => {
			const targets = draft.elements.filter((item) =>
				ids.includes(item.id),
			);
			const aligned = alignRects(
				targets.map((item) => ({
					x: item.x,
					y: item.y,
					w: item.w,
					h: item.h,
				})),
				axis,
			);
			targets.forEach((item, index) => {
				const next = aligned[index];
				if (!next) return;
				item.x = next.x;
				item.y = next.y;
			});
		});
	};

	useEditorShortcuts({
		undo: () => {
			if (!history.canUndo) return;
			history.undo();
			touch();
		},
		redo: () => {
			if (!history.canRedo) return;
			history.redo();
			touch();
		},
		copy: copySelection,
		paste: pasteClipboard,
		duplicate: duplicateSelection,
		remove: deleteSelection,
		selectAll: () =>
			selection.selectAll(layout.elements.map((item) => item.id)),
		escape: () => selection.clear(),
	});

	const selectForContextMenu = (
		_event: React.MouseEvent,
		elementId: string | null,
	) => {
		if (elementId && !selectedIds.includes(elementId)) {
			selection.set([elementId]);
		}
	};

	async function uploadArtwork(file: File | undefined) {
		if (!file) return;
		const contentType =
			file.type === "image/jpeg"
				? "image/jpeg"
				: file.type === "image/png"
					? "image/png"
					: null;
		if (!contentType) {
			toast.error("Envie PNG ou JPG.");
			return;
		}
		setUploading(true);
		try {
			const { uploadUrl, publicUrl } = await requestUpload.mutateAsync({
				purpose: "certificate-artwork",
				projectId,
				contentType,
				contentLength: file.size,
			});
			const response = await fetch(uploadUrl, {
				method: "PUT",
				body: file,
				headers: { "Content-Type": contentType },
			});
			if (!response.ok) {
				throw new Error(`Upload falhou (HTTP ${response.status}).`);
			}
			const luminance = await imageLuminance(file);
			const dark = luminance !== null && luminance < 0.5;
			if (luminance !== null) setArtworkIsDark(dark);
			let pixels: { w: number; h: number } | null = null;
			try {
				const bitmap = await createImageBitmap(file);
				pixels = { w: bitmap.width, h: bitmap.height };
				bitmap.close();
			} catch {
				pixels = null;
			}
			markDirty((draft) => {
				draft.artworkUrl = publicUrl;
				if (pixels) draft.artworkPixels = pixels;
				if (luminance === null) return;
				// Textos ainda com a cor padrão acompanham o novo fundo.
				for (const element of draft.elements) {
					if (NEUTRAL_TEXT_COLORS.has(element.color)) {
						element.color = dark ? "#ffffff" : "#111111";
					}
				}
			});
			toast.success("Arte enviada. Otimização aplicada ao salvar.");
		} catch (error) {
			toast.error(
				error instanceof Error ? error.message : "Falha no upload.",
			);
		} finally {
			setUploading(false);
		}
	}

	async function uploadSignatureImage(file: File | undefined) {
		if (!file) return null;
		if (file.type !== "image/png") {
			toast.error("Assinatura deve ser PNG com fundo transparente.");
			return null;
		}
		const { uploadUrl, publicUrl } = await signatureUpload.mutateAsync({
			purpose: "signature-artwork",
			projectId,
			contentType: "image/png",
			contentLength: file.size,
		});
		const response = await fetch(uploadUrl, {
			method: "PUT",
			body: file,
			headers: { "Content-Type": "image/png" },
		});
		if (!response.ok)
			throw new Error(`Upload falhou (${response.status}).`);
		return publicUrl;
	}

	async function duplicateFrom(
		sourceKind: Kind,
		sourceScope: "event" | "activity",
	) {
		try {
			const data = await utils.getCertificateTemplate.fetch({
				projectId,
				kind: sourceKind,
				scope: sourceScope,
			});
			const source = parseCertificateTemplateLayout(data.layout);
			markDirty((draft) => {
				draft.elements = source.elements;
				if (source.artworkUrl) draft.artworkUrl = source.artworkUrl;
				if (source.artworkPixels)
					draft.artworkPixels = source.artworkPixels;
			});
			toast.success(
				`Modelo copiado de ${KIND_LABEL[sourceKind]} (${sourceScope === "event" ? "evento" : "atividade"}).`,
			);
		} catch {
			toast.error("Não foi possível copiar o modelo.");
		}
	}

	const selected = selectedId
		? layout.elements.find((item) => item.id === selectedId)
		: null;

	const editingElement =
		editingId && selectedIds.includes(editingId)
			? (layout.elements.find(
					(item) =>
						item.id === editingId &&
						(item.type === "text" || item.type === "verification"),
				) ?? null)
			: null;
	const overlayGeometry = editingElement
		? certificateOverlayGeometry(editingElement)
		: null;
	const selectedGeometry = selected
		? certificateOverlayGeometry(selected)
		: null;

	const allFields = useMemo(() => {
		const custom = (fieldOptions.data?.fields ?? []).map((field) => ({
			key: `form:${field.key}`,
			label: `${field.label} (formulário)`,
		}));
		return [...BUILTIN_FIELDS, ...custom];
	}, [fieldOptions.data]);

	return (
		<div className="container-d py-container-v flex flex-col gap-6">
			<EditorToolbar
				canUndo={history.canUndo}
				canRedo={history.canRedo}
				onUndo={() => {
					history.undo();
					touch();
				}}
				onRedo={() => {
					history.redo();
					touch();
				}}
				onReset={() => {
					history.reset(initial);
					touch();
				}}
				onSave={saveManual}
				saving={saveMutation.isPending}
				autosaveStatus={autosave.status}
				lastSavedAt={autosave.lastSavedAt}
			/>

			<div className="flex flex-wrap items-center justify-between gap-3">
				<div>
					<h1 className="text-2xl font-semibold">
						Modelo de certificado
					</h1>
					<p className="text-muted-foreground text-sm">
						{KIND_LABEL[kind]} ·{" "}
						{scope === "event" ? "evento inteiro" : "por atividade"}{" "}
						· {ready ? "pronto" : "rascunho"}
						{!hasVerification ? " · sem verificação" : ""}
					</p>
				</div>
				<div className="flex items-center gap-3">
					<KeybindingsDialog
						extraShortcuts={[
							{
								keys: "Ctrl/Cmd + B",
								action: "Negrito no editor de texto",
							},
							{
								keys: "/ ou {{",
								action: "Sugerir campos no editor de texto",
							},
						]}
						trigger={
							<Button variant="ghost" size="sm">
								Atalhos
							</Button>
						}
					/>
					<CertificateGuideDialog
						trigger={
							<Button variant="ghost" size="sm">
								Como funciona
							</Button>
						}
					/>
					<Link
						className="text-primary text-sm underline"
						href="/dashboard/certificates"
					>
						Voltar para certificados
					</Link>
				</div>
			</div>

			{allWarnings.length > 0 ? (
				<Card className="border-amber-500/40">
					<CardHeader>
						<CardTitle className="text-sm">
							Avisos do modelo
						</CardTitle>
					</CardHeader>
					<CardContent>
						<ul className="list-disc pl-5 text-sm text-amber-700 dark:text-amber-400">
							{allWarnings.map((warning) => (
								<li key={warning}>{warning}</li>
							))}
						</ul>
					</CardContent>
				</Card>
			) : null}

			<div className="grid gap-6 lg:grid-cols-[1fr_380px]">
				<div className="flex min-w-0 flex-col gap-4">
					<Card>
						<CardHeader>
							<CardTitle>Configuração</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-4">
							<div className="grid gap-3 sm:grid-cols-2">
								<div className="flex max-w-xs flex-col gap-1 text-sm">
									<Label>Escopo</Label>
									<Select
										value={scope}
										onValueChange={(value) =>
											onScopeChange(
												value as "event" | "activity",
											)
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="event">
												Evento inteiro
											</SelectItem>
											<SelectItem value="activity">
												Por atividade
											</SelectItem>
										</SelectContent>
									</Select>
								</div>
								<div className="flex max-w-xs flex-col gap-1 text-sm">
									<Label>Copiar de outro modelo</Label>
									<Select
										value={duplicateSource || undefined}
										onValueChange={(value) => {
											setDuplicateSource(value);
											const [sourceKind, sourceScope] =
												value.split(":") as [
													Kind,
													"event" | "activity",
												];
											void duplicateFrom(
												sourceKind,
												sourceScope,
											).finally(() =>
												setDuplicateSource(""),
											);
										}}
									>
										<SelectTrigger>
											<SelectValue placeholder="Duplicar de…" />
										</SelectTrigger>
										<SelectContent>
											{(
												[
													"participant",
													"monitor",
													"speaker",
												] as Kind[]
											)
												.flatMap((sourceKind) =>
													(
														[
															"event",
															"activity",
														] as const
													).map((sourceScope) => ({
														sourceKind,
														sourceScope,
													})),
												)
												.filter(
													(option) =>
														option.sourceKind !==
															kind ||
														option.sourceScope !==
															scope,
												)
												.map((option) => (
													<SelectItem
														key={`${option.sourceKind}:${option.sourceScope}`}
														value={`${option.sourceKind}:${option.sourceScope}`}
													>
														{
															KIND_LABEL[
																option
																	.sourceKind
															]
														}{" "}
														·{" "}
														{option.sourceScope ===
														"event"
															? "evento"
															: "atividade"}
													</SelectItem>
												))}
										</SelectContent>
									</Select>
								</div>
							</div>

							<div className="flex flex-col gap-2">
								<Label className="flex items-center gap-1">
									Arte de fundo
									<InfoTip text="Ideal 3508 × 2480 px (300 dpi, A4 paisagem). A arte pode conter título, linhas e assinaturas; o app sobrepõe nome, textos e verificação. PNG/JPG viram JPEG otimizado ao salvar." />
								</Label>
								<input
									type="file"
									accept="image/png,image/jpeg"
									disabled={uploading}
									onChange={(event) => {
										void uploadArtwork(
											event.target.files?.[0],
										);
										event.target.value = "";
									}}
									className="text-sm"
								/>
								{layout.artworkUrl ? (
									layout.artworkUrl.endsWith(".pdf") ? (
										<a
											className="text-primary text-sm underline"
											href={layout.artworkUrl}
											target="_blank"
											rel="noreferrer"
										>
											Ver arte enviada
										</a>
									) : (
										// oxlint-disable-next-line next/no-img-element -- arte de impressão pode vir de host fora do next/image
										<img
											src={layout.artworkUrl}
											alt="Arte do certificado"
											className="w-full max-w-xl rounded-md border"
										/>
									)
								) : null}
								{uploading ? (
									<p className="text-muted-foreground text-xs">
										Enviando arte…
									</p>
								) : null}
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle className="flex flex-wrap items-center gap-3 text-base">
								Layout
								<label className="text-muted-foreground flex items-center gap-2 text-xs font-normal">
									<input
										type="checkbox"
										checked={showGrid}
										onChange={(event) =>
											setShowGrid(event.target.checked)
										}
									/>
									Grade
								</label>
							</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							<SelectionContextMenu
								selectedCount={selectedIds.length}
								onAlign={alignSelected}
								onCopy={copySelection}
								onDuplicate={duplicateSelection}
								onRemove={deleteSelection}
							>
								<div
									className="relative"
									style={{ containerType: "inline-size" }}
								>
									<CertificateCanvas
										layout={layout}
										selectedIds={selectedIds}
										onSelect={selection.select}
										onSelectMany={selection.set}
										onContextMenu={selectForContextMenu}
										onEditText={(id) => {
											const element =
												layout.elements.find(
													(item) => item.id === id,
												);
											if (
												element &&
												!element.locked &&
												(element.type === "text" ||
													element.type ===
														"verification")
											) {
												selection.set([id]);
												setEditingId(id);
											}
										}}
										editingId={editingId}
										onPatch={(fn, pushHistory) => {
											patch(fn, pushHistory ?? false);
											touch();
										}}
										showGrid={showGrid}
									/>
									{selected &&
									selectedGeometry &&
									!editingElement ? (
										<div
											className="bg-background/95 absolute z-20 flex items-center gap-0.5 rounded-md border p-1 shadow-md"
											style={{
												left: `calc(${selectedGeometry.left} + ${selectedGeometry.width} / 2)`,
												top: selectedGeometry.top,
												transform:
													"translate(-50%, calc(-100% - 16px))",
											}}
											onPointerDown={(event) =>
												event.stopPropagation()
											}
										>
											<Button
												type="button"
												size="icon-sm"
												variant="ghost"
												title={
													selected.enabled
														? "Ocultar elemento"
														: "Mostrar elemento"
												}
												aria-label={
													selected.enabled
														? "Ocultar elemento"
														: "Mostrar elemento"
												}
												onClick={() =>
													updateElement(selected.id, {
														enabled:
															!selected.enabled,
													})
												}
											>
												{selected.enabled ? (
													<Eye className="size-4" />
												) : (
													<EyeOff className="size-4" />
												)}
											</Button>
											<Button
												type="button"
												size="icon-sm"
												variant={
													selected.locked
														? "secondary"
														: "ghost"
												}
												className={
													selected.locked
														? "text-primary size-8"
														: "size-8"
												}
												aria-pressed={selected.locked}
												title={
													selected.locked
														? "Desbloquear elemento"
														: "Bloquear elemento"
												}
												aria-label={
													selected.locked
														? "Desbloquear elemento"
														: "Bloquear elemento"
												}
												onClick={() =>
													updateElement(selected.id, {
														locked: !selected.locked,
													})
												}
											>
												{selected.locked ? (
													<Lock className="size-4" />
												) : (
													<Unlock className="size-4" />
												)}
											</Button>
											<Button
												type="button"
												size="icon-sm"
												variant="ghost"
												className="text-destructive"
												title={
													selected.locked
														? "Desbloqueie para remover"
														: "Remover elemento"
												}
												aria-label="Remover elemento"
												disabled={selected.locked}
												onClick={() =>
													removeElement(selected.id)
												}
											>
												<Trash2 className="size-4" />
											</Button>
										</div>
									) : null}
									{editingElement && overlayGeometry ? (
										<InlineTextEditor
											key={editingElement.id}
											className="absolute z-30"
											style={{
												left: overlayGeometry.left,
												top: overlayGeometry.top,
												width: overlayGeometry.width,
											}}
											height={overlayGeometry.minHeight}
											fontSize={
												overlayGeometry.fontSizeCqw
											}
											fontFamily={
												editingElement.family ||
												"Poppins"
											}
											fontWeight={editingElement.weight}
											lineHeight={
												editingElement.lineHeight
											}
											color={editingElement.color}
											textAlign={editingElement.align}
											value={
												editingElement.type === "text"
													? editingElement.content
													: (editingElement.message ??
														"")
											}
											onChange={(value) =>
												updateElement(
													editingElement.id,
													editingElement.type ===
														"text"
														? { content: value }
														: { message: value },
													true,
												)
											}
											onClose={() => setEditingId(null)}
											placeholders={allFields}
										/>
									) : null}
								</div>
							</SelectionContextMenu>
							<div className="flex flex-wrap gap-2">
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => addElement("text")}
								>
									<Type className="size-4" /> Texto
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => addElement("dynamic_field")}
								>
									<Braces className="size-4" /> Campo
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => addElement("image")}
								>
									<ImageIcon className="size-4" /> Imagem
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() => addElement("qr")}
								>
									<QrCode className="size-4" /> QR
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={() =>
										addElement("verification_code")
									}
								>
									<Hash className="size-4" /> Código
								</Button>
								<Button
									type="button"
									size="sm"
									variant="outline"
									onClick={addVerificationMessage}
								>
									<Type className="size-4" /> Mensagem
								</Button>
								<span className="text-muted-foreground self-center text-xs">
									Clique duplo edita o texto no próprio layout
									· arraste no vazio para selecionar ·
									Shift+clique seleciona vários · guias
									encaixam bordas/centros · botão direito
									alinha · Ctrl+C/V/D copia/cola/duplica ·
									Delete remove
								</span>
							</div>
						</CardContent>
					</Card>

					<Card>
						<CardHeader>
							<CardTitle>Biblioteca de assinaturas</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							<div className="grid gap-2 sm:grid-cols-3">
								<input
									className="border-input bg-background h-9 rounded-md border px-3 text-sm"
									placeholder="Nome (ex.: Profa. Ana)"
									value={signatureName}
									onChange={(event) =>
										setSignatureName(event.target.value)
									}
								/>
								<input
									className="border-input bg-background h-9 rounded-md border px-3 text-sm"
									placeholder="Cargo (ex.: Coordenação)"
									value={signatureTitle}
									onChange={(event) =>
										setSignatureTitle(event.target.value)
									}
								/>
								<label className="flex items-center gap-2 text-sm">
									<span className="text-muted-foreground text-xs">
										PNG
									</span>
									<input
										type="file"
										accept="image/png"
										aria-label="Enviar assinatura em PNG"
										className="text-xs"
										onChange={(event) => {
											const file =
												event.target.files?.[0];
											if (
												!file ||
												!signatureName.trim()
											) {
												toast.error(
													"Informe o nome antes de enviar o PNG.",
												);
												return;
											}
											void uploadSignatureImage(file)
												.then((publicUrl) => {
													if (!publicUrl) return;
													createSignature.mutate({
														projectId,
														name: signatureName.trim(),
														title:
															signatureTitle.trim() ||
															undefined,
														imageUrl: publicUrl,
													});
												})
												.catch((error) =>
													toast.error(
														error instanceof Error
															? error.message
															: "Falha no upload.",
													),
												);
											event.target.value = "";
										}}
									/>
								</label>
							</div>
							<div className="grid gap-2 sm:grid-cols-2">
								{(signatures.data ?? []).map((signature) => (
									<div
										key={signature.id}
										className="flex items-center gap-2 rounded-md border p-2"
									>
										{/* oxlint-disable-next-line next/no-img-element -- assinatura hospedada fora do next/image */}
										<img
											src={signature.imageUrl}
											alt={signature.name}
											className="h-10 w-24 bg-white object-contain"
										/>
										<div className="min-w-0 flex-1">
											<p className="truncate text-sm font-medium">
												{signature.name}
											</p>
											{signature.title ? (
												<p className="text-muted-foreground truncate text-xs">
													{signature.title}
												</p>
											) : null}
										</div>
										<Button
											size="sm"
											variant="outline"
											onClick={() =>
												addSignatureElement(signature)
											}
										>
											Inserir
										</Button>
									</div>
								))}
								{(signatures.data ?? []).length === 0 ? (
									<p className="text-muted-foreground text-sm">
										Nenhuma assinatura. Envie um PNG com
										fundo transparente.
									</p>
								) : null}
							</div>
						</CardContent>
					</Card>
				</div>

				<aside className="flex flex-col gap-4 lg:sticky lg:top-14 lg:max-h-[calc(100svh-4.5rem)] lg:overflow-y-auto lg:pr-1">
					<Card>
						<CardHeader>
							<CardTitle>Elementos</CardTitle>
						</CardHeader>
						<CardContent className="flex flex-col gap-3">
							<div className="flex flex-wrap gap-2">
								{layout.elements.map((item) => {
									const ItemIcon = elementIcon(item);
									return (
										<div
											key={item.id}
											className={
												selectedIds.includes(item.id)
													? "flex items-center gap-1 rounded-md border border-blue-500 bg-blue-500/10 px-2 py-1 text-sm"
													: `flex items-center gap-1 rounded-md border px-2 py-1 text-sm ${item.enabled ? "" : "opacity-60"}`
											}
										>
											<ItemIcon className="text-muted-foreground size-3.5 shrink-0" />
											<button
												type="button"
												onClick={(event) =>
													selection.select(
														item.id,
														event.shiftKey ||
															event.metaKey ||
															event.ctrlKey,
													)
												}
											>
												{elementDisplayName(
													item,
													allFields,
												)}
											</button>
											<button
												type="button"
												aria-label={
													item.enabled
														? "Ocultar elemento"
														: "Mostrar elemento"
												}
												onClick={() =>
													updateElement(item.id, {
														enabled: !item.enabled,
													})
												}
											>
												{item.enabled ? (
													<Eye className="size-3.5" />
												) : (
													<EyeOff className="size-3.5" />
												)}
											</button>
											<button
												type="button"
												aria-label={
													item.locked
														? "Desbloquear elemento"
														: "Bloquear elemento"
												}
												title={
													item.locked
														? "Desbloquear"
														: "Bloquear"
												}
												className={
													item.locked
														? "text-primary"
														: undefined
												}
												onClick={() =>
													updateElement(item.id, {
														locked: !item.locked,
													})
												}
											>
												{item.locked ? (
													<Lock className="size-3.5" />
												) : (
													<Unlock className="size-3.5" />
												)}
											</button>
											<button
												type="button"
												className={
													item.locked
														? "text-muted-foreground cursor-not-allowed"
														: "text-destructive"
												}
												disabled={item.locked}
												onClick={() =>
													removeElement(item.id)
												}
												aria-label={`Remover ${item.id}`}
											>
												<Trash2 className="size-3.5" />
											</button>
										</div>
									);
								})}
							</div>

							{selectedIds.length > 1 ? (
								<MultiSelectionPanel
									count={selectedIds.length}
									onAlign={alignSelected}
									onCopy={copySelection}
									onDuplicate={duplicateSelection}
									onRemove={deleteSelection}
								/>
							) : selected ? (
								<ElementPanel
									element={selected}
									allFields={allFields}
									onChange={(elementPatch, pushHistory) =>
										updateElement(
											selected.id,
											elementPatch,
											pushHistory,
										)
									}
									onDuplicate={() =>
										duplicateElement(selected.id)
									}
									onRemove={() => removeElement(selected.id)}
								/>
							) : (
								<p className="text-muted-foreground text-sm">
									Selecione um elemento no canvas para editar.
								</p>
							)}
						</CardContent>
					</Card>

					<div className="flex justify-end gap-2">
						<Button
							variant="outline"
							disabled={sample.isPending}
							onClick={() =>
								sample.mutate({
									projectId,
									kind,
									scope,
									layout,
								})
							}
						>
							{sample.isPending ? "Gerando…" : "Gerar amostra"}
						</Button>
						<Button
							disabled={saveMutation.isPending}
							onClick={saveManual}
						>
							{saveMutation.isPending
								? "Salvando…"
								: hasVerification
									? "Salvar e publicar"
									: "Salvar rascunho"}
						</Button>
					</div>
					{!hasVerification ? (
						<p className="text-muted-foreground text-xs">
							Sem QR ou código de verificação o modelo fica como
							rascunho e não pode ser usado na emissão.
						</p>
					) : null}
				</aside>
			</div>
		</div>
	);
}

function elementDisplayName(
	item: CertificateTemplateElement,
	allFields: { key: string; label: string }[],
): string {
	if (item.type === "dynamic_field") {
		const field = allFields.find((entry) => entry.key === item.field);
		return `Campo: ${field?.label ?? item.field ?? "?"}`;
	}
	if (item.type === "verification") return "Verificação (legado)";
	if (item.type === "verification_code") return "Código de verificação";
	if (item.type === "image")
		return item.signatureId ? "Assinatura" : "Imagem";
	if (item.type === "qr") return "QR";
	const text = item.content.replace(/\*\*/g, "").trim();
	return text.length > 0
		? `Texto: ${text.slice(0, 28)}${text.length > 28 ? "…" : ""}`
		: "Texto vazio";
}

function elementIcon(item: CertificateTemplateElement) {
	if (item.type === "dynamic_field") return Braces;
	if (item.type === "verification" || item.type === "qr") return QrCode;
	if (item.type === "verification_code") return Hash;
	if (item.type === "image") return ImageIcon;
	return Type;
}

function downloadSample(result: { base64: string; fileName: string }) {
	const binary = atob(result.base64);
	const bytes = new Uint8Array(binary.length);
	for (let index = 0; index < binary.length; index++) {
		bytes[index] = binary.charCodeAt(index);
	}
	const url = URL.createObjectURL(
		new Blob([bytes], { type: "application/pdf" }),
	);
	const link = document.createElement("a");
	link.href = url;
	link.download = result.fileName;
	link.click();
	URL.revokeObjectURL(url);
}

function ElementPanel({
	element,
	allFields,
	onChange,
	onDuplicate,
	onRemove,
}: {
	element: CertificateTemplateElement;
	allFields: { key: string; label: string }[];
	onChange: (
		patch: Partial<CertificateTemplateElement>,
		pushHistory?: boolean,
	) => void;
	onDuplicate: () => void;
	onRemove: () => void;
}) {
	const fontCatalog = useMemo<FontCatalogEntry[]>(
		() => [...getCatalog()],
		[],
	);
	const fontEntry = useMemo(
		() => fontCatalog.find((entry) => entry.family === element.family),
		[fontCatalog, element.family],
	);
	const weightOptions = Array.from(
		new Set([
			...(fontEntry?.weights.length
				? fontEntry.weights
				: [300, 400, 500, 700]),
			element.weight,
		]),
	).sort((a, b) => a - b);

	return (
		<div className="grid gap-3 border-t pt-3 sm:grid-cols-2">
			<div className="flex items-center justify-between gap-2 sm:col-span-2">
				<span className="text-sm font-medium">
					Elemento selecionado
				</span>
				<div className="flex gap-2">
					<Button size="sm" variant="outline" onClick={onDuplicate}>
						<CopyPlus className="size-4" />
						Duplicar
					</Button>
					<Button
						size="sm"
						variant="outline"
						className="text-destructive"
						disabled={element.locked}
						onClick={onRemove}
					>
						<Trash2 className="size-4" />
						Remover
					</Button>
				</div>
			</div>
			{element.locked ? (
				<p className="text-muted-foreground text-xs sm:col-span-2">
					Elemento bloqueado. Use o cadeado no painel flutuante ou na
					lista para liberar a edição.
				</p>
			) : null}
			<fieldset className="contents" disabled={element.locked}>
				<div className="text-muted-foreground text-xs font-medium tracking-wide uppercase sm:col-span-2">
					Conteúdo
				</div>
				{element.type === "text" ? (
					<div className="flex flex-col gap-2 text-sm sm:col-span-2">
						<span className="flex items-center gap-1">
							Conteúdo
							<InfoTip text="Digite / ou {{ para inserir campos. O texto aceita **negrito**, ^^itálico^^, __sublinhado__ e ~~riscado~~." />
						</span>
						<RichTextEditor
							value={element.content}
							onChange={(content) => onChange({ content })}
							placeholders={allFields}
							previewMode="none"
							readOnly={element.locked}
							placeholder="Digite o texto do certificado e insira campos quando precisar…"
						/>
					</div>
				) : null}
				{element.type === "dynamic_field" ? (
					<div className="flex flex-col gap-2 text-sm">
						<Label>Campo</Label>
						<Select
							value={element.field ?? "participant_name"}
							onValueChange={(value) =>
								onChange({ field: value })
							}
						>
							<SelectTrigger>
								<SelectValue />
							</SelectTrigger>
							<SelectContent>
								{allFields.map((field) => (
									<SelectItem
										key={field.key}
										value={field.key}
									>
										{field.label}
									</SelectItem>
								))}
							</SelectContent>
						</Select>
					</div>
				) : null}
				{element.type === "image" ? (
					<label className="flex flex-col gap-2 text-sm sm:col-span-2">
						URL da imagem
						<input
							className="border-input bg-background h-9 rounded-md border px-3"
							value={element.imageUrl ?? ""}
							onChange={(event) =>
								onChange({ imageUrl: event.target.value })
							}
						/>
					</label>
				) : null}
				{element.type === "verification_code" ? (
					<p className="text-muted-foreground text-sm sm:col-span-2">
						Renderiza o código de verificação do certificado
						emitido. Ajuste fonte, cor e alinhamento abaixo.
					</p>
				) : null}
				{element.type === "verification" ? (
					<>
						<p className="text-muted-foreground text-sm sm:col-span-2">
							Bloco legado: prefira QR + código + mensagem
							separados. Ele continua funcionando nos modelos
							antigos.
						</p>
						<div className="flex flex-col gap-2 text-sm sm:col-span-2">
							Mensagem de verificação
							<RichTextEditor
								value={element.message ?? ""}
								onChange={(message) => onChange({ message })}
								placeholders={allFields}
								previewMode="none"
								readOnly={element.locked}
								minHeightClassName="min-h-20"
								placeholder="Explique como verificar o certificado…"
							/>
							{!(element.message ?? "").trim() ? (
								<p className="text-destructive text-xs">
									Mensagem vazia: enquanto estiver assim, o
									layout usa a mensagem padrão de verificação.
								</p>
							) : null}
						</div>
						<label className="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								checked={element.showQr ?? true}
								onChange={(event) =>
									onChange({ showQr: event.target.checked })
								}
							/>
							QR Code
						</label>
						<label className="flex items-center gap-2 text-sm">
							<input
								type="checkbox"
								checked={element.showCode ?? true}
								onChange={(event) =>
									onChange({ showCode: event.target.checked })
								}
							/>
							Código impresso
						</label>
						<label
							className="flex flex-col gap-2 text-sm"
							htmlFor={`qr-size-${element.id}`}
						>
							<span className="flex items-center gap-1">
								QR (mm)
								<InfoTip text="O QR aponta para a página de verificação do certificado. Redimensione pelo canvas (mínimo 15 mm de lado)." />
							</span>
							<NumberField
								id={`qr-size-${element.id}`}
								value={element.qrSizeMm ?? 15}
								min={10}
								max={80}
								step={1}
								suggestions={[10, 15, 20, 25, 30, 40, 50, 60]}
								ariaLabel="tamanho do QR em milímetros"
								onChange={(qrSizeMm) => onChange({ qrSizeMm })}
							/>
						</label>
						<div className="flex flex-col gap-2 text-sm">
							<Label>Canto do QR</Label>
							<Select
								value={element.qrCorner}
								onValueChange={(value) =>
									onChange({
										qrCorner: value as
											| "bottom-right"
											| "top-right"
											| "bottom-left"
											| "top-left",
									})
								}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="bottom-right">
										Inferior direito
									</SelectItem>
									<SelectItem value="top-right">
										Superior direito
									</SelectItem>
									<SelectItem value="bottom-left">
										Inferior esquerdo
									</SelectItem>
									<SelectItem value="top-left">
										Superior esquerdo
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
					</>
				) : null}
				{element.type !== "image" && element.type !== "qr" ? (
					<>
						<div className="text-muted-foreground text-xs font-medium tracking-wide uppercase sm:col-span-2">
							Tipografia
						</div>
						<div className="flex flex-col gap-2 text-sm">
							<Label>Fonte</Label>
							<FontFamilyPicker
								value={element.family}
								onChange={(entry) => {
									const available =
										entry.weights.length > 0
											? entry.weights
											: [element.weight];
									const nearest = available.reduce(
										(best, weight) =>
											Math.abs(weight - element.weight) <
											Math.abs(best - element.weight)
												? weight
												: best,
										available[0]!,
									);
									onChange({
										family: entry.family,
										weight: nearest,
									});
								}}
							/>
						</div>
						<div className="flex flex-col gap-2 text-sm">
							<Label>Peso</Label>
							<Select
								value={String(element.weight)}
								onValueChange={(value) =>
									onChange({ weight: Number(value) })
								}
							>
								<SelectTrigger className="w-full">
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									{weightOptions.map((weight) => (
										<SelectItem
											key={weight}
											value={String(weight)}
										>
											{WEIGHT_LABELS[weight]
												? `${weight} · ${WEIGHT_LABELS[weight]}`
												: String(weight)}
										</SelectItem>
									))}
								</SelectContent>
							</Select>
						</div>
						<label
							className="flex flex-col gap-2 text-sm"
							htmlFor={`font-size-${element.id}`}
						>
							Tamanho (pt)
							<NumberField
								id={`font-size-${element.id}`}
								value={element.fontSizePt}
								min={4}
								max={144}
								step={4}
								suggestions={FONT_SIZE_SUGGESTIONS}
								ariaLabel="tamanho da fonte em pontos"
								onChange={(fontSizePt) =>
									onChange({
										fontSizePt,
										...(element.minFontSizePt > fontSizePt
											? { minFontSizePt: fontSizePt }
											: {}),
									})
								}
							/>
						</label>
						{element.boxMode === "fit" ? (
							<label
								className="flex flex-col gap-2 text-sm"
								htmlFor={`min-font-size-${element.id}`}
							>
								<span className="flex items-center gap-1">
									Tamanho mínimo (pt)
									<InfoTip text="O ajuste automático reduz até este tamanho antes de aplicar reticências." />
								</span>
								<NumberField
									id={`min-font-size-${element.id}`}
									value={element.minFontSizePt}
									min={4}
									max={element.fontSizePt}
									step={2}
									suggestions={FONT_SIZE_SUGGESTIONS}
									ariaLabel="tamanho mínimo da fonte"
									onChange={(minFontSizePt) =>
										onChange({ minFontSizePt })
									}
								/>
							</label>
						) : null}
						<label
							className="flex flex-col gap-2 text-sm"
							htmlFor={`line-height-${element.id}`}
						>
							Altura da linha
							<NumberField
								id={`line-height-${element.id}`}
								value={element.lineHeight}
								min={0.8}
								max={3}
								step={0.1}
								decimals={2}
								suggestions={LINE_HEIGHT_SUGGESTIONS}
								ariaLabel="altura da linha"
								onChange={(lineHeight) =>
									onChange({ lineHeight })
								}
							/>
						</label>
						<div className="flex flex-col gap-2 text-sm">
							<Label className="flex items-center gap-1">
								Cor do texto
								<InfoTip
									text={`Escolha uma cor com contraste suficiente sobre a arte.${element.type === "verification" ? " O QR permanece preto por legibilidade; a cor vale para a mensagem e o código." : ""}`}
								/>
							</Label>
							<div className="flex flex-wrap items-center gap-2">
								<ColorPicker
									key={`${element.id}-${element.color}`}
									color={element.color}
									live
									onChange={(color) =>
										onChange({ color: color ?? "#111111" })
									}
								/>
								{["#111111", "#ffffff"].map((swatch) => (
									<button
										key={swatch}
										type="button"
										className="h-7 w-7 rounded-full border shadow-sm"
										style={{ background: swatch }}
										aria-label={`Usar cor ${swatch}`}
										title={swatch}
										onClick={() =>
											onChange({ color: swatch })
										}
									/>
								))}
							</div>
						</div>
						<div className="text-muted-foreground text-xs font-medium tracking-wide uppercase sm:col-span-2">
							Caixa de texto
						</div>
						<div className="flex flex-col gap-2 text-sm sm:col-span-2">
							<Label className="flex items-center gap-1">
								Modo da caixa
								<InfoTip
									text={
										element.boxMode === "scale"
											? "Redimensione pelas alças verticais ou cantos para aumentar/diminuir a fonte. O texto que não couber é cortado com reticências."
											: "O texto quebra e reduz até o tamanho mínimo para caber na caixa."
									}
								/>
							</Label>
							<Select
								value={element.boxMode}
								onValueChange={(value) => {
									const boxMode = value as "fit" | "scale";
									onChange({
										boxMode,
										...(boxMode === "fit" &&
										element.minFontSizePt >
											element.fontSizePt
											? {
													minFontSizePt:
														element.fontSizePt,
												}
											: {}),
									});
								}}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="fit">
										Ajustar o texto à caixa
									</SelectItem>
									<SelectItem value="scale">
										Escalar a fonte com a caixa
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-2 text-sm">
							<Label>Alinhamento</Label>
							<Select
								value={element.align}
								onValueChange={(value) =>
									onChange({
										align: value as
											| "left"
											| "center"
											| "right",
									})
								}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="left">
										Esquerda
									</SelectItem>
									<SelectItem value="center">
										Centro
									</SelectItem>
									<SelectItem value="right">
										Direita
									</SelectItem>
								</SelectContent>
							</Select>
						</div>
						<div className="flex flex-col gap-2 text-sm">
							<Label>Âncora vertical</Label>
							<Select
								value={element.anchor}
								onValueChange={(value) =>
									onChange({
										anchor: value as "top" | "bottom",
									})
								}
							>
								<SelectTrigger>
									<SelectValue />
								</SelectTrigger>
								<SelectContent>
									<SelectItem value="top">Topo</SelectItem>
									<SelectItem value="bottom">Base</SelectItem>
								</SelectContent>
							</Select>
						</div>
						{element.boxMode === "fit" ? (
							<>
								<div className="flex flex-col gap-2 text-sm">
									<Label className="flex items-center gap-1">
										Máx. linhas
										<InfoTip text="Quando desligado, a altura da caixa decide quantas linhas cabem." />
									</Label>
									<label className="flex items-center gap-2 text-sm">
										<input
											type="checkbox"
											checked={element.maxLines !== null}
											onChange={(event) =>
												onChange({
													maxLines: event.target
														.checked
														? 4
														: null,
												})
											}
										/>
										Limitar linhas
									</label>
									{element.maxLines !== null ? (
										<NumberField
											value={element.maxLines}
											min={1}
											max={1000}
											step={1}
											suggestions={MAX_LINES_SUGGESTIONS}
											ariaLabel="máximo de linhas"
											onChange={(maxLines) =>
												onChange({ maxLines })
											}
										/>
									) : null}
								</div>
								<div className="flex flex-col gap-2 text-sm">
									<Label>Quando o texto não cabe</Label>
									<Select
										value={element.overflow}
										onValueChange={(value) =>
											onChange({
												overflow: value as
													| "ellipsis"
													| "shrink",
											})
										}
									>
										<SelectTrigger>
											<SelectValue />
										</SelectTrigger>
										<SelectContent>
											<SelectItem value="ellipsis">
												Reticências
											</SelectItem>
											<SelectItem value="shrink">
												Reduzir fonte para caber
											</SelectItem>
										</SelectContent>
									</Select>
								</div>
							</>
						) : null}
					</>
				) : null}
			</fieldset>
		</div>
	);
}
