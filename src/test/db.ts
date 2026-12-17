import { randomUUID } from 'node:crypto'
import { prisma } from '@/lib/prisma'

export async function cleanDatabase() {
  const connection = new URL(process.env.DATABASE_URL || '')
  if (!['localhost', '127.0.0.1', '[::1]'].includes(connection.hostname) || !connection.pathname.endsWith('_test')) throw new Error('Database tests require a local database named *_test.')
  await prisma.$executeRawUnsafe(`
    TRUNCATE TABLE
      "AssistantTurnLease",
      "DiscardedUpload",
      "RateLimitBucket",
      "AccountDeletionJob",
      "Report",
      "Reaction",
      "Message",
      "ConversationParticipant",
      "Conversation",
      "Notification",
      "TripGear",
      "Participant",
      "Trip",
      "Friendship",
      "Waitlist",
      "GearItem",
      "Category",
      "User"
    RESTART IDENTITY CASCADE
  `)
}

export async function createTestUser(overrides: Record<string, unknown> = {}) {
  const uid = randomUUID()
  return prisma.user.create({
    data: {
      email: `test-${uid}@example.com`,
      username: `testuser-${uid}`,
      ...overrides,
    },
  })
}

export async function createTestCategory(name = 'Shelter') {
  return prisma.category.create({ data: { name } })
}
