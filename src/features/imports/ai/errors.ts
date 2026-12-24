import {
  APICallError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  RetryError,
} from "ai";
import { z } from "zod";
import type { ImportErrorCode } from "../messages.ts";

const fromStatus = (status: number | undefined): ImportErrorCode => {
  if (status === 402) return "budget_reached";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  // Photos that are too much for one request.
  if (status === 413) return "too_long";
  if (status === 400 || status === 401 || status === 403 || status === 404)
    return "config";
  return status !== undefined && status >= 500 ? "provider_down" : "unknown";
};

const Body = z.object({
  error: z.object({ details: z.object({ error_code: z.string() }) }),
});
/** The monthly cap is a 429 like "too many requests". Only the code in the answer tells them apart. */
function isSpent(body: string | undefined): boolean {
  try {
    const { error } = Body.parse(JSON.parse(body ?? ""));
    return error.details.error_code === "enforced_spend_limit_reached";
  } catch {
    return false;
  }
}

export function toImportErrorCode(error: unknown): ImportErrorCode {
  if (RetryError.isInstance(error)) return toImportErrorCode(error.lastError);
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  )
    return "timeout";
  if (APICallError.isInstance(error))
    return isSpent(error.responseBody)
      ? "budget_reached"
      : fromStatus(error.statusCode);
  if (NoObjectGeneratedError.isInstance(error)) {
    if (error.finishReason === "length") return "too_long";
    if (error.finishReason === "content-filter") return "refused";
    return "bad_output";
  }
  if (NoOutputGeneratedError.isInstance(error)) return "bad_output";
  return "unknown";
}
