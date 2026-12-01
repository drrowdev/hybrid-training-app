import { MAX_REPLY_CHARS } from "@/lib/coach/reply-limits";

/** The longest side of an image sent to be read: enough to read small print on a screenshot, and the least that keeps it well under what the server takes. */
export const IMAGE_MAX_EDGE = 1800;
/** The most an image sent to the server may be, in bytes. The server refuses more than 3.5 MB; the picture is made smaller until it fits. */
export const IMAGE_MAX_BYTES = 3_400_000;

/** The size an image is drawn at: as it is when its longer side is within `max`, and otherwise scaled down to it with the shape kept. Whole pixels, at least one. */
export function fitSize(width: number, height: number, max: number = IMAGE_MAX_EDGE): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!(longest > 0) || !Number.isFinite(longest)) return { width: 1, height: 1 };
  if (longest <= max) return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  const scale = max / longest;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** What the field holds once the words read from an image are in it: after what was already written, on a line of their own, or null when together they are more than one message can hold. */
export function withImageText(draft: string, text: string): string | null {
  const read = text.trim();
  const before = draft.replace(/\s+$/, "");
  const joined = before === "" ? read : `${before}\n${read}`;
  return joined.length > MAX_REPLY_CHARS ? null : joined;
}
