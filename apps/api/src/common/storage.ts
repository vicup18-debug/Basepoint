import { randomBytes } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { BadRequestException } from "@nestjs/common";

/**
 * Uploaded images (product photos, category images). Stored on the API's disk under
 * UPLOAD_DIR and served at /uploads. Before launch, swap this for the S3-compatible
 * bucket: only this file changes.
 */
export const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR?.trim() || "uploads");
const MAX_BYTES = 5 * 1024 * 1024;

export interface UploadedImage {
  buffer: Buffer;
  size: number;
  mimetype: string;
  originalname: string;
}

/** Checks the file really is an image by its first bytes, not its name. */
function imageType(buffer: Buffer): "jpg" | "png" | "webp" | null {
  if (buffer.length > 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (buffer.length > 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return "png";
  if (buffer.length > 12 && buffer.subarray(0, 4).toString() === "RIFF" && buffer.subarray(8, 12).toString() === "WEBP")
    return "webp";
  return null;
}

export function publicBase(): string {
  const port = process.env.PORT ?? "4000";
  return (process.env.API_PUBLIC_URL?.trim() || `http://localhost:${port}`).replace(/\/$/, "");
}

export async function saveImage(file: UploadedImage | undefined, folder: string): Promise<string> {
  if (!file?.buffer?.length) throw new BadRequestException("Choose a photo to upload.");
  if (file.size > MAX_BYTES) throw new BadRequestException("Photos can be up to 5MB.");
  const ext = imageType(file.buffer);
  if (!ext) throw new BadRequestException("Upload a JPG, PNG or WebP photo.");
  const name = `${randomBytes(12).toString("hex")}.${ext}`;
  await mkdir(join(UPLOAD_DIR, folder), { recursive: true });
  await writeFile(join(UPLOAD_DIR, folder, name), file.buffer);
  return `${publicBase()}/uploads/${folder}/${name}`;
}

export async function removeImage(url: string): Promise<void> {
  const prefix = `${publicBase()}/uploads/`;
  if (!url.startsWith(prefix)) return;
  const relative = url.slice(prefix.length);
  if (relative.includes("..")) return;
  await unlink(join(UPLOAD_DIR, relative)).catch(() => undefined);
}

// ===== Private documents (vendor KYC: CAC certificate, director ID, ...) =====
// These are NEVER served from /uploads. They live in a separate folder and are only
// streamed by endpoints that check who is asking. Before launch, move them to a PRIVATE
// bucket (no public access), next to the public photo bucket.
export const PRIVATE_UPLOAD_DIR = resolve(process.env.PRIVATE_UPLOAD_DIR?.trim() || "private-uploads");
const DOCUMENT_KEY = /^[a-z0-9-]{1,80}\/[a-f0-9]{24}\.(pdf|jpg|png)$/;
export const DOCUMENT_MIME = { pdf: "application/pdf", jpg: "image/jpeg", png: "image/png" } as const;

function documentType(buffer: Buffer): "pdf" | "jpg" | "png" | null {
  if (buffer.length > 5 && buffer.subarray(0, 5).toString("latin1") === "%PDF-") return "pdf";
  const image = imageType(buffer);
  return image === "jpg" || image === "png" ? image : null;
}

/** Saves a PDF, JPG or PNG (checked by its first bytes) and returns its private key, "folder/name.ext". */
export async function saveDocument(file: UploadedImage | undefined, folder: string): Promise<string> {
  if (!file?.buffer?.length) throw new BadRequestException("Choose a file to upload.");
  if (file.size > MAX_BYTES) throw new BadRequestException("Documents can be up to 5MB.");
  const ext = documentType(file.buffer);
  if (!ext) throw new BadRequestException("Upload a PDF, JPG or PNG file.");
  if (!/^[a-z0-9-]{1,80}$/.test(folder)) throw new Error("Invalid document folder");
  const key = `${folder}/${randomBytes(12).toString("hex")}.${ext}`;
  await mkdir(join(PRIVATE_UPLOAD_DIR, folder), { recursive: true });
  await writeFile(join(PRIVATE_UPLOAD_DIR, key), file.buffer);
  return key;
}

/** Where a stored document is on disk, or null for a key that isn't one of ours. */
export function documentFile(key: string): { path: string; mimeType: string; ext: "pdf" | "jpg" | "png" } | null {
  if (!DOCUMENT_KEY.test(key)) return null;
  const ext = key.slice(key.lastIndexOf(".") + 1) as "pdf" | "jpg" | "png";
  return { path: join(PRIVATE_UPLOAD_DIR, key), mimeType: DOCUMENT_MIME[ext], ext };
}

export async function removeDocument(key: string): Promise<void> {
  const file = documentFile(key);
  if (file) await unlink(file.path).catch(() => undefined);
}
