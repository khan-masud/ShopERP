import path from "path";
import { appEnv } from "@/lib/server/env";

/** Files the app keeps on disk. They live outside public/ so nothing is served by accident. */
export function storagePath(...parts: string[]) {
  const root = appEnv.STORAGE_DIR
    ? path.resolve(/* turbopackIgnore: true */ appEnv.STORAGE_DIR)
    : path.join(/* turbopackIgnore: true */ process.cwd(), "storage");
  return path.join(root, ...parts);
}
