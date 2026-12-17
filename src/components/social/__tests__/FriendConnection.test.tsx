import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { FriendConnection } from '@/components/social/FriendConnection'

const mocks = vi.hoisted(() => ({ send: vi.fn(), respond: vi.fn(), cancel: vi.fn(), refresh: vi.fn(), error: vi.fn() }))
vi.mock('@/app/actions/social', () => ({ sendFriendRequest: mocks.send, respondToFriendRequest: mocks.respond, cancelFriendRequest: mocks.cancel }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('sonner', () => ({ toast: { error: mocks.error } }))
describe('friend profile connection controls', () => {
  const props = { currentUserId: 'owner', targetUserId: 'friend', requestId: 'request' }
  beforeEach(() => { vi.clearAllMocks(); mocks.send.mockResolvedValue({ success: true }); mocks.respond.mockResolvedValue({ success: true }); mocks.cancel.mockResolvedValue({ success: true }) })
  it('sends a request and refreshes the relationship', async () => { render(<FriendConnection {...props} status="NONE" />); await userEvent.click(screen.getByRole('button', { name: 'Send friend request' })); await waitFor(() => expect(mocks.send).toHaveBeenCalledWith('owner', 'friend')); expect(mocks.refresh).toHaveBeenCalled() })
  it.each([['Accept request', 'ACCEPTED'], ['Decline', 'DECLINED']])('responds using %s', async (label, status) => { render(<FriendConnection {...props} status="PENDING_RECEIVED" />); await userEvent.click(screen.getByRole('button', { name: label })); await waitFor(() => expect(mocks.respond).toHaveBeenCalledWith('request', status, 'owner')) })
  it('cancels a sent request', async () => { render(<FriendConnection {...props} status="PENDING_SENT" />); await userEvent.click(screen.getByRole('button', { name: 'Cancel request' })); await waitFor(() => expect(mocks.cancel).toHaveBeenCalledWith('request', 'owner')) })
  it('disables connection controls for blocked profiles', () => { render(<FriendConnection {...props} status="BLOCKED" />); expect(screen.queryByRole('button')).not.toBeInTheDocument() })
  it('surfaces request failures without claiming success', async () => { mocks.send.mockResolvedValue({ success: false, error: 'Cannot send request' }); render(<FriendConnection {...props} status="NONE" />); await userEvent.click(screen.getByRole('button', { name: 'Send friend request' })); await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Cannot send request')); expect(mocks.refresh).not.toHaveBeenCalled() })
})
