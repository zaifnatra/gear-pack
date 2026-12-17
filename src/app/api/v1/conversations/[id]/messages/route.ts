import {
  getAuthorizedMessages,
  isConversationParticipant,
  sendMessage,
} from "@/lib/services/messages";
import { syncMessages } from "@/lib/services/message-sync";
import { getApiUser } from "@/lib/supabase/api";
import { forbidden, parseBody, respond, unauthorized } from "@/lib/api/respond";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

const SendSchema = z.object({
  content: z.string().min(1).max(5000),
  replyToId: z.string().optional(),
  clientMessageId: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
});

export async function GET(request: Request, { params }: Params) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;

  const { id } = await params;
  const { searchParams } = new URL(request.url);
  if (searchParams.has("sync"))
    return respond(
      await syncMessages(
        id,
        auth.user.id,
        searchParams.get("sync") || undefined,
      ),
    );
  if (!(await isConversationParticipant(id, auth.user.id))) {
    return forbidden("You are not part of this conversation");
  }

  const cursor = searchParams.get("cursor") ?? undefined;
  const limitParam = Number(searchParams.get("limit"));
  const limit =
    Number.isInteger(limitParam) && limitParam > 0 && limitParam <= 100
      ? limitParam
      : 30;

  return respond(await getAuthorizedMessages(id, auth.user.id, cursor, limit));
}

export async function POST(request: Request, { params }: Params) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;

  const { id } = await params;
  if (!(await isConversationParticipant(id, auth.user.id))) {
    return forbidden("You are not part of this conversation");
  }

  const parsed = await parseBody(request, SendSchema);
  if (parsed.response) return parsed.response;

  return respond(
    await sendMessage(
      id,
      auth.user.id,
      parsed.data.content,
      parsed.data.replyToId,
      parsed.data.clientMessageId,
    ),
  );
}
