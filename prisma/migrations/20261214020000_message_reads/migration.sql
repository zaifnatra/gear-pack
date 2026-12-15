ALTER TABLE "Message" ADD COLUMN "sequence" SERIAL NOT NULL;
WITH ordered AS (SELECT id, ROW_NUMBER() OVER (ORDER BY "createdAt", id)::integer AS position FROM "Message")
UPDATE "Message" m SET "sequence" = ordered.position FROM ordered WHERE ordered.id = m.id;
CREATE UNIQUE INDEX "Message_sequence_key" ON "Message"("sequence");
CREATE INDEX "Message_conversationId_sequence_idx" ON "Message"("conversationId", "sequence");
ALTER TABLE "ConversationParticipant" ADD COLUMN "lastReadSequence" INTEGER NOT NULL DEFAULT 0;
UPDATE "ConversationParticipant" cp SET "lastReadSequence" = COALESCE((SELECT MAX(m."sequence") FROM "Message" m WHERE m."conversationId" = cp."conversationId" AND m."createdAt" <= cp."lastReadAt"), 0);
