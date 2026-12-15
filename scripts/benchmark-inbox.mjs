import pg from "pg";
import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

const connection = new URL(process.env.DATABASE_URL || "");
if (
  !["localhost", "127.0.0.1", "[::1]"].includes(connection.hostname) ||
  !connection.pathname.endsWith("_test")
)
  throw new Error("Run benchmarks only against a local *_test database.");
const pool = new pg.Pool({ connectionString: connection.toString(), max: 10 });
const users = [],
  conversations = [];
const query = `SELECT COUNT(*) AS count FROM "ConversationParticipant" cp
JOIN "Conversation" c ON c.id = cp."conversationId"
WHERE cp."userId" = $1 AND NOT cp."isArchived"
AND (c."tripId" IS NULL OR EXISTS (SELECT 1 FROM "Participant" p WHERE p."tripId" = c."tripId" AND p."userId" = $1 AND p.status = 'ACCEPTED'))
AND (c."isGroup" OR NOT EXISTS (
 SELECT 1 FROM "ConversationParticipant" other JOIN "Friendship" f
 ON (f."userId" = $1 AND f."friendId" = other."userId") OR (f."friendId" = $1 AND f."userId" = other."userId")
 WHERE other."conversationId" = c.id AND f.status = 'BLOCKED'
))
AND EXISTS (SELECT 1 FROM "Message" m WHERE m."conversationId" = c.id AND m."senderId" <> $1 AND m."deletedAt" IS NULL AND m."sequence" > cp."lastReadSequence")`;
const median = (values) =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
try {
  for (const size of [1, 10, 100]) {
    const owner = randomUUID(),
      peer = randomUUID();
    users.push(owner, peer);
    await pool.query(
      'INSERT INTO "User" (id,email,username,"updatedAt") SELECT id, id || \'@benchmark.example\', id, NOW() FROM unnest($1::text[]) AS id',
      [[owner, peer]],
    );
    const ids = Array.from({ length: size }, () => randomUUID());
    conversations.push(...ids);
    await pool.query(
      'INSERT INTO "Conversation" (id,"updatedAt") SELECT id,NOW() FROM unnest($1::text[]) AS id',
      [ids],
    );
    await pool.query(
      'INSERT INTO "ConversationParticipant" (id,"userId","conversationId","lastReadAt") SELECT gen_random_uuid()::text,$1,id,NOW() - INTERVAL \'1 hour\' FROM unnest($2::text[]) AS id',
      [owner, ids],
    );
    await pool.query(
      'INSERT INTO "ConversationParticipant" (id,"userId","conversationId") SELECT gen_random_uuid()::text,$1,id FROM unnest($2::text[]) AS id',
      [peer, ids],
    );
    await pool.query(
      'INSERT INTO "Message" (id,content,"senderId","conversationId") SELECT gen_random_uuid()::text,\'benchmark\',$1,id FROM unnest($2::text[]) AS id CROSS JOIN generate_series(1,100)',
      [peer, ids],
    );
    const legacy = async () => {
      const { rows } = await pool.query(
        'SELECT "conversationId","lastReadAt" FROM "ConversationParticipant" WHERE "userId"=$1 AND NOT "isArchived"',
        [owner],
      );
      const counts = await Promise.all(
        rows.map((row) =>
          pool.query(
            'SELECT COUNT(*) AS count FROM "Message" WHERE "conversationId"=$1 AND "senderId" <> $2 AND "deletedAt" IS NULL AND "createdAt" > $3',
            [row.conversationId, owner, row.lastReadAt],
          ),
        ),
      );
      return counts.filter((result) => Number(result.rows[0].count) > 0).length;
    };
    const improved = async () =>
      Number((await pool.query(query, [owner])).rows[0].count);
    const before = [],
      after = [];
    await legacy();
    await improved();
    for (let index = 0; index < 15; index++) {
      let start = performance.now();
      if ((await legacy()) !== size) throw new Error("Legacy count mismatch");
      before.push(performance.now() - start);
      start = performance.now();
      if ((await improved()) !== size) throw new Error("New count mismatch");
      after.push(performance.now() - start);
    }
    console.log(
      JSON.stringify({
        conversations: size,
        messages: size * 100,
        oldQueries: 1 + size,
        newQueries: 1,
        oldMedianMs: +median(before).toFixed(3),
        newMedianMs: +median(after).toFixed(3),
        speedup: +(median(before) / median(after)).toFixed(2),
      }),
    );
  }
} finally {
  if (conversations.length)
    await pool.query('DELETE FROM "Conversation" WHERE id=ANY($1::text[])', [
      conversations,
    ]);
  if (users.length)
    await pool.query('DELETE FROM "User" WHERE id=ANY($1::text[])', [users]);
  await pool.end();
}
