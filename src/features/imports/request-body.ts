import type { z } from "zod";
import { cleanJson } from "@/domain/clean-text";

/** Enough for 20,000 letters of any alphabet. */
const MAX_BYTES = 100_000;

/**
 * The checked JSON of a request, or null. It stops reading at the limit, whatever the header says about the length.
 * Only application/json: a form on another website cannot send that.
 */
export async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
): Promise<T | null> {
  const type = request.headers.get("content-type")?.split(";")[0]?.trim();
  if (type !== "application/json" || !request.body) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of request.body) {
    size += chunk.byteLength;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  try {
    const body = cleanJson(Buffer.concat(chunks).toString("utf8"));
    const parsed = schema.safeParse(body);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
