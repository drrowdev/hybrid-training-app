import { send } from "@vercel/queue";

export async function sendReview(id: string) {
  await send("coach-reviews", { id }, { idempotencyKey: id, retentionSeconds: 900 });
}
