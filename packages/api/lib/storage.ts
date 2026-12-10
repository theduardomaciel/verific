import {
	GetObjectCommand,
	PutObjectCommand,
	S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { randomUUID } from "node:crypto";

import { env } from "@verific/env";

import {
	IMAGE_PURPOSES,
	isPassthroughPurpose,
	type ImagePurpose,
	type PurposeConfig,
	type UploadContentType,
} from "../uploads";

export { IMAGE_PURPOSES, isPassthroughPurpose };
export type { ImagePurpose, UploadContentType };

// PNG preserva alpha e é renderizado por Gmail/Outlook; WebP é o padrão
// enxuto para as finalidades que não vão para e-mail.
const PNG_MIME = "image/png";

/** Busca a configuração da finalidade validando a chave em runtime. */
function configForPurpose(purpose: string): PurposeConfig {
	const config = (
		IMAGE_PURPOSES as Record<string, PurposeConfig | undefined>
	)[purpose];
	if (!config) throw new Error("Finalidade de arquivo inválida.");
	return config;
}

/** Extensão de arquivo para um content-type aceito no upload. */
export function extensionForContentType(contentType: string): string {
	if (contentType === "image/png") return "png";
	if (contentType === "image/jpeg") return "jpg";
	if (contentType === "image/webp") return "webp";
	if (contentType === "application/pdf") return "pdf";
	throw new Error(`Tipo de arquivo inválido: ${contentType}.`);
}

export interface StorageAdapter {
	isConfigured(): boolean;
	buildKey(
		purpose: ImagePurpose,
		projectId: string,
		extension?: string,
	): string;
	getPublicUrl(key: string): string;
	extractKey(publicUrlOrKey: string): string | null;
	createPresignedPut(input: {
		key: string;
		contentType: string;
		contentLength: number;
	}): Promise<{ uploadUrl: string; publicUrl: string }>;
	putObject(input: {
		key: string;
		bytes: Uint8Array;
		contentType: string;
	}): Promise<void>;
	getObjectBytes(key: string): Promise<Uint8Array>;
	createPresignedGet(key: string, expiresIn?: number): Promise<string>;
	deleteObject(key: string): Promise<void>;
}

function getConfig() {
	return {
		endpoint: env.S3_ENDPOINT,
		region: env.S3_REGION ?? "auto",
		bucket: env.S3_BUCKET,
		accessKeyId: env.S3_ACCESS_KEY_ID,
		secretAccessKey: env.S3_SECRET_ACCESS_KEY,
		publicBaseUrl: (
			env.S3_PUBLIC_BASE_URL ?? env.NEXT_PUBLIC_STORAGE_BASE_URL
		)?.replace(/\/$/, ""),
		forcePathStyle: env.S3_FORCE_PATH_STYLE ?? true,
	};
}

function createS3Client() {
	const { endpoint, region, accessKeyId, secretAccessKey, forcePathStyle } =
		getConfig();
	return new S3Client({
		endpoint,
		region,
		forcePathStyle,
		credentials:
			accessKeyId && secretAccessKey
				? { accessKeyId, secretAccessKey }
				: undefined,
	});
}

/** Extensão padrão de uma finalidade quando o caller não informa uma. */
function defaultExtension(purpose: ImagePurpose): string {
	const config = configForPurpose(purpose);
	if (config.kind === "passthrough") return "bin";
	return config.outputMime[0] === PNG_MIME ? "png" : "webp";
}

function assertAllowedContentType(purpose: string, contentType: string): void {
	const config = configForPurpose(purpose);
	if (config.kind === "passthrough") {
		if (!config.allowedMime.includes(contentType)) {
			throw new Error(
				`Tipo de arquivo inválido. Envie ${config.allowedMime.join(", ")}.`,
			);
		}
		return;
	}
	if (!config.outputMime.includes(contentType as UploadContentType)) {
		throw new Error(
			`Tipo inválido. O otimizador deve converter para ${config.outputMime.join(" ou ")}.`,
		);
	}
}

export const storage: StorageAdapter = {
	isConfigured() {
		const {
			endpoint,
			bucket,
			accessKeyId,
			secretAccessKey,
			publicBaseUrl,
		} = getConfig();
		return Boolean(
			endpoint &&
			bucket &&
			accessKeyId &&
			secretAccessKey &&
			publicBaseUrl,
		);
	},

	buildKey(purpose, projectId, extension?: string) {
		const safeProject = projectId.replace(/[^a-zA-Z0-9-_]/g, "");
		const ext = extension ?? defaultExtension(purpose);
		return `${purpose}/${safeProject}/${randomUUID()}.${ext}`;
	},

	getPublicUrl(key) {
		const { publicBaseUrl } = getConfig();
		if (!publicBaseUrl) throw new Error("Armazenamento não configurado.");
		const cleanKey = key.replace(/^\/+/, "");
		return `${publicBaseUrl}/${cleanKey}`;
	},

	extractKey(publicUrlOrKey) {
		if (!publicUrlOrKey) return null;
		const { publicBaseUrl, bucket } = getConfig();
		if (publicBaseUrl && publicUrlOrKey.startsWith(publicBaseUrl)) {
			return publicUrlOrKey
				.slice(publicBaseUrl.length)
				.replace(/^\/+/, "");
		}
		if (bucket && publicUrlOrKey.includes(`/${bucket}/`)) {
			return publicUrlOrKey.split(`/${bucket}/`).pop() ?? null;
		}
		if (!publicUrlOrKey.startsWith("http")) return publicUrlOrKey;
		return null;
	},

	async createPresignedPut({ key, contentType, contentLength }) {
		const { bucket } = getConfig();
		if (!this.isConfigured() || !bucket) {
			throw new Error(
				"Armazenamento S3 não configurado. Defina S3_ENDPOINT, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY e S3_PUBLIC_BASE_URL.",
			);
		}
		const purpose = key.split("/")[0] ?? "";
		const config = configForPurpose(purpose);
		assertAllowedContentType(purpose, contentType);
		if (contentLength > config.maxBytes) {
			throw new Error("Arquivo excede o tamanho máximo permitido.");
		}
		const client = createS3Client();
		const command = new PutObjectCommand({
			Bucket: bucket,
			Key: key,
			ContentType: contentType,
			ContentLength: contentLength,
			CacheControl: config.cacheControl,
		});
		const uploadUrl = await getSignedUrl(client, command, {
			expiresIn: 300,
		});
		return { uploadUrl, publicUrl: this.getPublicUrl(key) };
	},

	async putObject({ key, bytes, contentType }) {
		const { bucket } = getConfig();
		if (!this.isConfigured() || !bucket) {
			throw new Error(
				"Armazenamento S3 não configurado. Defina as variáveis S3_*.",
			);
		}
		const purpose = key.split("/")[0] ?? "";
		const config = configForPurpose(purpose);
		if (bytes.byteLength > config.maxBytes) {
			throw new Error("Arquivo excede o tamanho máximo permitido.");
		}
		const client = createS3Client();
		await client.send(
			new PutObjectCommand({
				Bucket: bucket,
				Key: key,
				ContentType: contentType,
				CacheControl: config.cacheControl,
				Body: bytes,
			}),
		);
	},

	async getObjectBytes(key) {
		const { bucket } = getConfig();
		if (!this.isConfigured() || !bucket) {
			throw new Error("Armazenamento S3 não configurado.");
		}
		const client = createS3Client();
		const response = await client.send(
			new GetObjectCommand({ Bucket: bucket, Key: key }),
		);
		if (!response.Body) throw new Error("Objeto vazio no armazenamento.");
		const body = response.Body as {
			transformToByteArray?: () => Promise<Uint8Array>;
		};
		if (body.transformToByteArray) {
			return body.transformToByteArray();
		}
		const chunks: Uint8Array[] = [];
		for await (const chunk of response.Body as AsyncIterable<Uint8Array>) {
			chunks.push(new Uint8Array(chunk));
		}
		return new Uint8Array(Buffer.concat(chunks));
	},

	async createPresignedGet(key, expiresIn = 3600) {
		const { bucket } = getConfig();
		if (!this.isConfigured() || !bucket) {
			throw new Error("Armazenamento S3 não configurado.");
		}
		const client = createS3Client();
		const command = new GetObjectCommand({ Bucket: bucket, Key: key });
		return getSignedUrl(client, command, { expiresIn });
	},

	async deleteObject(key) {
		const { bucket } = getConfig();
		if (!this.isConfigured() || !bucket || !key) return;
		const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
		const client = createS3Client();
		await client.send(
			new DeleteObjectCommand({ Bucket: bucket, Key: key }),
		);
	},
};

export function validateUploadInput(input: {
	purpose: ImagePurpose;
	contentType: string;
	contentLength: number;
}) {
	const config = configForPurpose(input.purpose);
	assertAllowedContentType(input.purpose, input.contentType);
	if (input.contentLength <= 0 || input.contentLength > config.maxBytes) {
		throw new Error("Tamanho de arquivo inválido.");
	}
}
