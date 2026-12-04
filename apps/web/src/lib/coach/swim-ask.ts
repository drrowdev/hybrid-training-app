import type { ReplyStore, StoredSwimProposal } from "./reply-store";

/**
 * Whether the athlete has written to the coach since it asked the questions it has open for a swimming plan. Their newest message is read from the moment the questions were kept, so that notes written between do not hide it.
 * Questions that are answered are not put to them again, and the plan can be asked for. An unread reply is as if there were none.
 */
export async function swimAskAnswered(replies: Pick<ReplyStore, "replies">, kept: readonly StoredSwimProposal[]): Promise<boolean> {
  const open = kept.filter((entry) => entry.status === "pending" && entry.plan === null).at(-1);
  if (!open) return false;
  return (await replies.replies(open.createdAt, 1).catch(() => [])).length > 0;
}
