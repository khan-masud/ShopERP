import fs from "fs/promises";
import path from "path";
import { storagePath } from "@/lib/server/storage";

const IMAGE_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  // Only for files uploaded before SVG was turned off.
  ".svg": "image/svg+xml",
};

const FILE_NAME = /^[A-Za-z0-9-]+\.[a-z]+$/;

/** Decides the type from the file's own bytes, because a name or header can say anything. */
export function detectImageExtension(bytes: Buffer): ".png" | ".jpg" | ".webp" | ".ico" | null {
  const startsWith = (signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte);

  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ".png";
  if (startsWith([0xff, 0xd8, 0xff])) return ".jpg";
  if (startsWith([0x00, 0x00, 0x01, 0x00])) return ".ico";
  if (bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WEBP") {
    return ".webp";
  }

  return null;
}

export async function saveSiteAsset(fileName: string, bytes: Buffer) {
  const dir = storagePath("uploads", "site-settings");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, fileName), bytes, { flag: "wx" });
  return `/uploads/site-settings/${fileName}`;
}

export async function readSiteAsset(fileName: string) {
  const type = IMAGE_TYPES[path.extname(fileName)];
  if (!type || !FILE_NAME.test(fileName)) {
    return null;
  }

  // Older versions saved uploads in the public folder.
  const folders = [
    storagePath("uploads", "site-settings"),
    path.join(process.cwd(), "public", "uploads", "site-settings"),
  ];

  for (const folder of folders) {
    try {
      return { type, bytes: await fs.readFile(/* turbopackIgnore: true */ path.join(/* turbopackIgnore: true */ folder, fileName)) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        throw error;
      }
    }
  }

  return null;
}
