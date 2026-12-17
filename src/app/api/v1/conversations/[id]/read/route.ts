import { markAsRead } from "@/lib/services/messages";
import { getApiUser } from "@/lib/supabase/api";
import { respond, unauthorized, badRequest } from "@/lib/api/respond";

import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

export async function POST(request: Request, { params }: Params) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;

  const { id } = await params;
  let payload: unknown = {};
  try {
    const body = await request.text();
    if (body.trim()) payload = JSON.parse(body);
  } catch {
    return badRequest("Invalid JSON body");
  }
  const parsed = z
    .object({ throughMessageId: z.string().min(1).max(100).optional() })
    .safeParse(payload);
  if (!parsed.success) return badRequest("Invalid read marker");
  return respond(
    await markAsRead(id, auth.user.id, parsed.data.throughMessageId),
  );
}
