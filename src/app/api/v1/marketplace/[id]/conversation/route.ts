import { openListingConversation } from "@/lib/services/marketplace";
import { getApiUser } from "@/lib/supabase/api";
import { respond, unauthorized } from "@/lib/api/respond";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;
  return respond(
    await openListingConversation(auth.user.id, (await context.params).id),
  );
}
