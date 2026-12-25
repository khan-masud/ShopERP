import { readSiteAsset } from "@/lib/server/site-assets";

export async function GET(_request: Request, { params }: { params: Promise<{ file: string }> }) {
  const asset = await readSiteAsset((await params).file);
  if (!asset) {
    return new Response("Not found", { status: 404 });
  }

  return new Response(new Uint8Array(asset.bytes), {
    headers: {
      "Content-Type": asset.type,
      // Every upload gets a new name, so a file never changes.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
