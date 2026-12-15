import type { Prisma } from '@prisma/client'

/** Serialize both directions of a friendship, including requests and blocks. */
export async function lockFriendshipPair(tx: Prisma.TransactionClient, firstId: string, secondId: string) {
  const pair = [firstId, secondId].sort()
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`friendship:${JSON.stringify(pair)}`}, 0))`
}
