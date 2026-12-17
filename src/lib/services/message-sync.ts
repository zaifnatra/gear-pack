import { prisma } from "@/lib/prisma";
import { conversationAccess } from "./messages";

const PAGE_SIZE = 100;
const MAX_REVISION = BigInt("9223372036854775807");
const include = {
  sender: {
    select: { id: true, username: true, fullName: true, avatarUrl: true },
  },
  replyTo: {
    select: { id: true, content: true, sender: { select: { username: true } } },
  },
  reactions: { include: { user: { select: { id: true, username: true } } } },
} as const;

export function parseMessageRevision(value: string | undefined) {
  if (value === undefined) return null;
  if (!/^(0|[1-9][0-9]{0,18})$/.test(value))
    throw new Error("Invalid message cursor");
  const revision = BigInt(value);
  if (revision > MAX_REVISION) throw new Error("Invalid message cursor");
  return revision;
}

/** A bounded, commit-ordered delta. Auth is rechecked for every page. */
export async function syncMessages(
  conversationId: string,
  userId: string,
  cursor?: string,
) {
  let after: bigint | null;
  try {
    after = parseMessageRevision(cursor);
  } catch {
    return {
      success: false as const,
      error: "Invalid message cursor.",
      code: "BAD_REQUEST" as const,
    };
  }
  try {
    return await prisma.$transaction(
      async (tx) => {
        // Authorization and message reads share one snapshot on every page.
        if (
          (await tx.accountDeletionJob.findUnique({
            where: { userId },
            select: { id: true },
          })) ||
          !(await tx.conversation.findFirst({
            where: {
              AND: [conversationAccess(userId), { id: conversationId }],
            },
            select: { id: true },
          }))
        )
          return {
            success: false as const,
            error: "This conversation is unavailable.",
            code: "FORBIDDEN" as const,
          };
        // Read the journal head before message data in the SAME repeatable snapshot.
        // An insert/edit committed during this read appears in the next delta.
        const states = await tx.$queryRaw<
          { revision: bigint; retainedThrough: bigint }[]
        >`
        SELECT "revision", "retainedThrough" FROM "ConversationMessageSync" WHERE "conversationId" = ${conversationId}
      `;
        const head = states[0]?.revision ?? BigInt(0);
        const retained = states[0]?.retainedThrough ?? BigInt(0);
        if (after !== null && after > head)
          return {
            success: false as const,
            error: "Invalid message cursor.",
            code: "BAD_REQUEST" as const,
          };
        if (after === null || after < retained) {
          const rows = await tx.message.findMany({
            where: { conversationId },
            orderBy: { sequence: "desc" },
            take: 31,
            include,
          });
          const page = rows.slice(0, 30);
          return {
            success: true as const,
            data: page.reverse(),
            removedIds: [] as string[],
            createdIds: [] as string[],
            cursor: head.toString(),
            hasMore: false,
            reset: after !== null,
            nextCursor:
              rows.length > 30 ? `sequence:${rows[29].sequence}` : null,
          };
        }
        const changes = await tx.$queryRaw<
          { revision: bigint; messageId: string; kind: string }[]
        >`
        SELECT "revision", "messageId", "kind" FROM "MessageChange"
        WHERE "conversationId" = ${conversationId} AND "revision" > ${after} AND "revision" <= ${head}
        ORDER BY "revision" ASC LIMIT ${PAGE_SIZE + 1}
      `;
        const delivered = changes.slice(0, PAGE_SIZE);
        const ids = [...new Set(delivered.map((change) => change.messageId))];
        const data = ids.length
          ? await tx.message.findMany({
              where: { conversationId, id: { in: ids } },
              include,
              orderBy: { sequence: "asc" },
            })
          : [];
        const present = new Set(data.map((message) => message.id));
        return {
          success: true as const,
          data,
          removedIds: ids.filter((id) => !present.has(id)),
          createdIds: [
            ...new Set(
              delivered
                .filter((change) => change.kind === "CREATE")
                .map((change) => change.messageId),
            ),
          ],
          cursor: (changes.length > PAGE_SIZE
            ? delivered.at(-1)!.revision
            : head
          ).toString(),
          hasMore: changes.length > PAGE_SIZE,
          reset: false,
          nextCursor: null,
        };
      },
      { isolationLevel: "RepeatableRead" },
    );
  } catch {
    return {
      success: false as const,
      error: "Could not refresh messages. Try again.",
      code: "UNAVAILABLE" as const,
    };
  }
}
