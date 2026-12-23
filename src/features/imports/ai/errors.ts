import { GatewayError } from "@ai-sdk/gateway";
import {
  APICallError,
  NoObjectGeneratedError,
  NoOutputGeneratedError,
  RetryError,
} from "ai";
import type { ImportErrorCode } from "../messages.ts";

const fromStatus = (status: number | undefined): ImportErrorCode => {
  if (status === 402) return "budget_reached";
  if (status === 429) return "rate_limited";
  if (status === 408 || status === 504) return "timeout";
  // Photos that are too much for one request, at the gateway or at the provider.
  if (status === 413) return "too_long";
  if (status === 400 || status === 401 || status === 403 || status === 404)
    return "config";
  return status !== undefined && status >= 500 ? "provider_down" : "unknown";
};

/** By status, not by class: the Gateway wraps the same problem in different classes. */
export function toImportErrorCode(error: unknown): ImportErrorCode {
  if (RetryError.isInstance(error)) return toImportErrorCode(error.lastError);
  if (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  )
    return "timeout";
  // The SDK replaces a missing or wrong key with a plain Error of this name.
  if (error instanceof Error && error.name === "GatewayAuthenticationError")
    return "config";
  if (GatewayError.isInstance(error)) return fromStatus(error.statusCode);
  if (APICallError.isInstance(error)) return fromStatus(error.statusCode);
  if (NoObjectGeneratedError.isInstance(error)) {
    if (error.finishReason === "length") return "too_long";
    if (error.finishReason === "content-filter") return "refused";
    return "bad_output";
  }
  if (NoOutputGeneratedError.isInstance(error)) return "bad_output";
  return "unknown";
}
