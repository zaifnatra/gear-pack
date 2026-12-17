import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ auth: vi.fn(), remove: vi.fn(), signOut: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.auth, signOut: mocks.signOut } }) }));
vi.mock('@/lib/services/users', () => ({ deleteAccount: mocks.remove }));
vi.mock('next/navigation', () => ({ redirect: (url: string) => { throw new Error(`redirect:${url}`); } }));
import { deleteAccount } from '@/app/actions/user';
beforeEach(() => { vi.clearAllMocks(); mocks.auth.mockResolvedValue({ data: { user: { id: 'current' } }, error: null }); mocks.remove.mockResolvedValue({ success: false, error: 'Unavailable' }); });
it('does not delete a new session account for an old displayed confirmation', async () => {
  expect(await deleteAccount('previous')).toEqual({ success: false, error: 'Unauthorized' });
  expect(mocks.remove).not.toHaveBeenCalled(); expect(mocks.signOut).not.toHaveBeenCalled();
});
it('rejects an authentication error even when a user accompanies it', async () => {
  mocks.auth.mockResolvedValue({ data: { user: { id: 'current' } }, error: new Error('expired') });
  expect(await deleteAccount('current')).toEqual({ success: false, error: 'Unauthorized' });
  expect(mocks.remove).not.toHaveBeenCalled();
});
it('only dispatches deletion for the verified displayed account', async () => {
  expect(await deleteAccount('current')).toEqual({ success: false, error: 'Unavailable' });
  expect(mocks.remove).toHaveBeenCalledWith('current'); expect(mocks.signOut).not.toHaveBeenCalled();
});
