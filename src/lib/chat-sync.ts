/** Merge bounded deltas without putting ancient, unloaded edits into the viewport. */
export function mergeMessageChanges<
  T extends {
    id: string;
    sequence?: number;
    content: string;
    createdAt: Date;
    sender: { username: string };
    replyTo?: {
      id: string;
      content: string;
      sender: { username: string };
    } | null;
  },
>(
  previous: T[],
  incoming: T[],
  createdIds: string[],
  removedIds: string[],
): T[] {
  if (!incoming.length && !removedIds.length) return previous;
  const changed = new Map(incoming.map((message) => [message.id, message]));
  const removed = new Set(removedIds);
  const loaded = new Set(previous.map((message) => message.id));
  const next = previous
    .filter((message) => !removed.has(message.id))
    .map((message) => changed.get(message.id) ?? message);
  for (const id of createdIds) {
    const message = changed.get(id);
    if (message && !loaded.has(id) && !removed.has(id)) {
      next.push(message);
      loaded.add(id);
    }
  }
  return next
    .map((message) => {
      if (!message.replyTo) return message;
      if (removed.has(message.replyTo.id)) return { ...message, replyTo: null };
      const target = changed.get(message.replyTo.id);
      return target
        ? {
            ...message,
            replyTo: {
              id: target.id,
              content: target.content,
              sender: { username: target.sender.username },
            },
          }
        : message;
    })
    .sort((a, b) =>
      a.sequence != null && b.sequence != null
        ? a.sequence - b.sequence
        : new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() ||
          a.id.localeCompare(b.id),
    );
}
