import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";

export class AIAccountUnavailableError extends Error {
  constructor() {
    super("This account is being removed.");
    this.name = "AIAccountUnavailableError";
  }
}

async function lockActiveAccount(tx: Prisma.TransactionClient, userId: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`account-delete:${userId}`}, 0))`;
  if (
    (await tx.accountDeletionJob.findUnique({
      where: { userId },
      select: { id: true },
    })) ||
    !(await tx.user.findUnique({ where: { id: userId }, select: { id: true } }))
  )
    throw new AIAccountUnavailableError();
}

/** Recheck immediately before provider dispatch; no network runs inside this transaction. */
export async function assertAssistantAccountActive(userId: string) {
  await prisma.$transaction((tx) => lockActiveAccount(tx, userId));
}

export const ASSISTANT_TURN_LEASE_SECONDS = 180;
export class AITurnBusyError extends Error {
  constructor(
    message = "PackBot is still answering your last message. Wait a moment, then send this message again.",
  ) {
    super(message);
    this.name = "AITurnBusyError";
  }
}

/** Atomic across instances; no transaction stays open during a provider request. */
export async function acquireAssistantTurn(
  userId: string,
): Promise<string | null> {
  const token = randomUUID();
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, userId);
    const rows = await tx.$queryRaw<{ token: string }[]>`
      INSERT INTO "AssistantTurnLease" ("userId", "token", "expiresAt")
      VALUES (${userId}, ${token}, (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + (${ASSISTANT_TURN_LEASE_SECONDS}::int * INTERVAL '1 second'))
      ON CONFLICT ("userId") DO UPDATE SET "token" = EXCLUDED."token", "expiresAt" = EXCLUDED."expiresAt"
      WHERE "AssistantTurnLease"."expiresAt" <= (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      RETURNING "token"
    `;
    return rows[0]?.token ?? null;
  });
}

export async function assertAssistantTurn(userId: string, token: string) {
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, userId);
    const rows = await tx.$queryRaw<{ userId: string }[]>`
      SELECT "userId" FROM "AssistantTurnLease"
      WHERE "userId" = ${userId} AND "token" = ${token} AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
    `;
    if (!rows.length)
      throw new AITurnBusyError(
        "Your PackBot request expired. Please send your message again.",
      );
  });
}

/** The lease row lock fences writes against expired-token takeover. */
export async function persistAssistantTurn(
  userId: string,
  token: string,
  data: Prisma.UserUpdateInput,
) {
  return prisma.$transaction(async (tx) => {
    await lockActiveAccount(tx, userId);
    const rows = await tx.$queryRaw<{ userId: string }[]>`
      SELECT "userId" FROM "AssistantTurnLease"
      WHERE "userId" = ${userId} AND "token" = ${token} AND "expiresAt" > (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
      FOR UPDATE
    `;
    if (!rows.length)
      throw new AITurnBusyError(
        "Your PackBot request expired. Please send your message again.",
      );
    return tx.user.update({ where: { id: userId }, data });
  });
}

/** A stale worker can never release a newer worker's lease. */
export async function releaseAssistantTurn(userId: string, token: string) {
  try {
    await prisma.assistantTurnLease.deleteMany({ where: { userId, token } });
  } catch {
    console.error(JSON.stringify({ event: "assistant_turn_release_failed" }));
  }
}
