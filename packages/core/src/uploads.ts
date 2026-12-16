import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { paths } from "./paths.ts";

const TYPES: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
};
export const MAX_IMAGES = 6;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

export interface Upload {
  type: string;
  bytes: Uint8Array;
}

/** Save pasted images to the task's uploads folder; returns their paths. Throws on a bad file. */
export function saveImages(taskId: string, images: Upload[]): string[] {
  if (images.length === 0) return [];
  if (images.length > MAX_IMAGES) throw new Error(`Up to ${MAX_IMAGES} images per message`);
  const dir = paths.uploads(taskId);
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  return images.map((image, i) => {
    const ext = TYPES[image.type];
    if (!ext) throw new Error("Only PNG, JPEG, GIF or WebP images");
    if (image.bytes.byteLength > MAX_IMAGE_BYTES) throw new Error("Each image must be under 5 MB");
    const file = join(dir, `${stamp}-${i + 1}.${ext}`);
    writeFileSync(file, image.bytes);
    return file;
  });
}

/** The line added to a message so the agent opens the images. */
export function withImages(text: string, files: string[]): string {
  if (files.length === 0) return text;
  const list = files.map((f) => `- ${f}`).join("\n");
  return `${text}\n\nImages I pasted (open each with your Read tool before answering):\n${list}`.trim();
}
