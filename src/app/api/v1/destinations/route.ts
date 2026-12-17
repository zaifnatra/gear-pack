import { NextResponse } from 'next/server';
import { badRequest, getClientIp, tooManyRequests } from '@/lib/api/respond';
import { checkRateLimit } from '@/lib/rate-limit';
import { searchDestinations } from '@/lib/services/destinations';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.trim() || '';
  if (query.length < 2 || query.length > 120 || /[\u0000-\u001f]/.test(query)) return badRequest('Enter a place name between 2 and 120 characters.');
  const limit = await checkRateLimit(`destination-search:${getClientIp(request)}`, 20, 60_000);
  if (!limit.allowed) return tooManyRequests('Please wait before searching again.');
  const result = await searchDestinations(query);
  return NextResponse.json(result, { status: result.success ? 200 : 503 });
}
