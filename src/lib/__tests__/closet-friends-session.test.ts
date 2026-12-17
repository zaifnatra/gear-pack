import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ session: vi.fn(), gear: vi.fn(), friends: vi.fn(), requests: vi.fn(), sent: vi.fn() }));
vi.mock('@/lib/server-session', () => ({ getCurrentUser: mocks.session }));
vi.mock('@/app/actions/gear', () => ({ getGearItems: mocks.gear }));
vi.mock('@/app/actions/social', () => ({ getFriends: mocks.friends, getPendingRequests: mocks.requests, getSentRequests: mocks.sent }));
vi.mock('@/components/gear/GearClosetView', () => ({ GearClosetView: 'div' }));
vi.mock('@/components/social/SocialDashboardView', () => ({ SocialDashboardView: 'div' }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
import GearPage from '@/app/dashboard/gear/page';
import SocialPage from '@/app/dashboard/social/page';
const pages = [() => GearPage(), () => SocialPage({ searchParams: Promise.resolve({}) })];
beforeEach(() => { vi.clearAllMocks(); mocks.session.mockResolvedValue({ id: 'owner' }); for (const read of [mocks.gear,mocks.friends,mocks.requests,mocks.sent]) read.mockResolvedValue({success:true,data:[]}); });
it.each(pages)('keeps authentication outages retryable before private reads', async page => {
  mocks.session.mockRejectedValue(new Error('Authentication is temporarily unavailable. Please try again.'));
  await expect(page()).rejects.toThrow('Authentication is temporarily unavailable');
  for (const read of [mocks.gear,mocks.friends,mocks.requests,mocks.sent]) expect(read).not.toHaveBeenCalled();
});
it.each(pages)('redirects only a confirmed unsigned visitor', async page => {
  mocks.session.mockResolvedValue(null); await expect(page()).rejects.toThrow('redirect:/login');
  for (const read of [mocks.gear,mocks.friends,mocks.requests,mocks.sent]) expect(read).not.toHaveBeenCalled();
});
it.each(pages)('loads the private page under the verified account', async page => { expect(await page()).toBeTruthy(); expect(mocks.session).toHaveBeenCalledTimes(1); });
