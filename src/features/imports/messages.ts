// What a person reads when an import, a search or an AI recipe did not work, and what they can do then.

/** Stored in imports.error_code. */
export type ImportErrorCode =
  | "timeout"
  | "rate_limited"
  | "budget_reached"
  | "config"
  | "provider_down"
  | "refused"
  | "too_long"
  | "bad_output"
  /** The photo is too blurry. */
  | "unreadable"
  /** The site refused, or the page is gone. */
  | "blocked"
  | "unknown";

/** again = same photos once more, photo = new photos, paste = copy the text over, type = by hand */
export type WayOut = "again" | "photo" | "paste" | "type";

export function importMessage(
  code: string | null,
  hasPhotos: boolean,
): { text: string; ways: WayOut[] } {
  switch (code) {
    case "unreadable":
      return {
        text: "This photo is too blurry to read.",
        ways: ["photo", "type"],
      };
    case "blocked":
      return {
        text: "This site does not let us read the page. Paste the text or add a screenshot.",
        ways: ["paste", "photo", "type"],
      };
    case "timeout":
    case "provider_down":
      return {
        text: `Reading took too long.${hasPhotos ? " Your photos are saved." : ""}`,
        ways: ["again", "type"],
      };
    case "rate_limited":
      return {
        text: "Too many requests. Try again in a minute.",
        ways: ["again", "type"],
      };
    case "budget_reached":
      return { text: "The monthly AI budget is used up.", ways: ["type"] };
    case "bad_output":
    case "refused":
    case "too_long":
      return {
        text: "This could not be read automatically.",
        ways: ["again", "type"],
      };
    default:
      return { text: "Something is wrong on our side.", ways: ["type"] };
  }
}

/** For the owner, who tries the app on the local stack: this answer has nothing to do with what they sent. */
export function sampleText(
  source: "photo" | "text" | "link" | "search" | "ai",
): string {
  switch (source) {
    case "photo":
      return "Sample, not read from your photo.";
    case "text":
      return "Sample, not read from your text.";
    case "ai":
      return "Sample, not written for you.";
    default:
      return "Sample, not from the web.";
  }
}
