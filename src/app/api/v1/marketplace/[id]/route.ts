import { getListing } from "@/lib/services/marketplace";
import { respond } from "@/lib/api/respond";
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return respond(await getListing((await context.params).id));
}
