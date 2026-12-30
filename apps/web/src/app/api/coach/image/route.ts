import { legacyRoute } from "@/lib/coach/planner-gate";
import { NextResponse } from "next/server";
import { coachStore } from "@/lib/coach/coach-store";
import { MAX_IMAGE_BYTES } from "@/lib/coach/image-read";
import { imageRequest, logImageRefused } from "@/lib/coach/image-request";
import { replyStore } from "@/lib/coach/reply-store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";

/** Reading an image takes seconds; the model is given less than this (`IMAGE_CALL_TIMEOUT_MS`), so a slow one is reported as such before the function is stopped. */
export const maxDuration = 120;

/** What a form carries beyond the file in it: its boundaries and field headers. */
const FORM_OVERHEAD_BYTES = 64 * 1024;

const respond = (body: Record<string, unknown>, status: number) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

/** The body of a request, read only up to a limit: what a client says its length is is not taken, and a body that runs past the limit is dropped as soon as it does. */
async function bodyWithin(request: Request, limit: number): Promise<{ bytes: Uint8Array<ArrayBuffer> } | { seen: number }> {
  const chunks: Uint8Array[] = [];
  let seen = 0;
  const reader = request.body?.getReader();
  for (;;) {
    const part = await reader?.read();
    if (!part || part.done) break;
    seen += part.value.byteLength;
    if (seen > limit) {
      await reader?.cancel().catch(() => undefined);
      return { seen };
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(seen);
  let at = 0;
  for (const chunk of chunks) { bytes.set(chunk, at); at += chunk.byteLength; }
  return { bytes };
}

/**
 * POST /api/coach/image
 *
 * Reads the training in an image the signed-in athlete attached (one file in the field `image`) into plain text, which the browser puts in the message for them to check. Nothing of the image or of the text is kept, and nothing
 * in their plan is changed: what they send is sent as any message to the coach is. The browser is told what happened, and the text when there is one.
 */
export async function POST(request: Request) {
  const deadline = Date.now() + (maxDuration - 10) * 1000;
  const { data: { user } } = await getAuthUser();
  if (!user) return respond({ kind: "signed_out" }, 401);
  return legacyRoute(user.id, async () => {
    const limit = MAX_IMAGE_BYTES + FORM_OVERHEAD_BYTES;
    const declared = Number(request.headers.get("content-length"));
    if (declared > limit) {
      logImageRefused("too_large", declared);
      return respond({ kind: "too_large" }, 413);
    }
    const body = await bodyWithin(request, limit);
    if ("seen" in body) {
      logImageRefused("too_large", body.seen);
      return respond({ kind: "too_large" }, 413);
    }
    let upload: { bytes: Uint8Array } | null = null;
    try {
      const form = await new Response(body.bytes, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
      const file = form.get("image");
      if (file instanceof Blob) upload = { bytes: new Uint8Array(await file.arrayBuffer()) };
    } catch {
      // Not a form: refused as no image below.
    }

    const own = await createClient();
    const admin = createAdmin();
    const { data: profile } = await own.from("profiles").select("timezone").eq("id", user.id).maybeSingle();
    const result = await imageRequest({
      deadline,
      store: coachStore(admin, user.id),
      replies: replyStore(own, admin, user.id),
      env: process.env,
      ...(typeof profile?.timezone === "string" ? { timezone: profile.timezone } : {}),
    }, upload);
    return respond(result.body, result.status);
  });
}
