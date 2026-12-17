import { markSold, SaleConfirmationSchema } from "@/lib/services/marketplace";
import { getApiUser } from "@/lib/supabase/api";
import { parseBody, respond, unauthorized } from "@/lib/api/respond";
export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  const auth = await getApiUser(request);
  if (!auth) return unauthorized();
  if ('response' in auth) return auth.response;
  const parsed = await parseBody(request, SaleConfirmationSchema);
  if (parsed.response) return parsed.response;
  return respond(
    await markSold(auth.user.id, (await context.params).id, parsed.data),
  );
}
