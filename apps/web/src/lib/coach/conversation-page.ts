import type { ReplyStore } from "./reply-store";
import { isRunId } from "./ids";

const BEGINNING = "1970-01-01T00:00:00.000Z";
const PAGE_SIZE = 20;

/** Messages keep their results across weekly notes; their own timestamps page the conversation. */
export async function conversationPage(store: ReplyStore, before?: string) {
  const cursor = isRunId(before) ? await store.statement(before) : null;
  const found = await store.replies(BEGINNING, PAGE_SIZE + 1, { ...(cursor ? { before: cursor } : {}), chatOnly: true });
  const replies = found.slice(-PAGE_SIZE);
  const ids = replies.map((entry) => entry.id);
  const [proposals, nothings, says] = await Promise.all([
    store.proposals(BEGINNING, PAGE_SIZE, ids),
    store.nothings(BEGINNING, PAGE_SIZE, ids),
    store.says(BEGINNING, PAGE_SIZE, ids),
  ]);
  return { replies, proposals, nothings, says, earlier: found.length > PAGE_SIZE ? replies[0]!.id : null };
}
