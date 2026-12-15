import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InviteFriendModal } from '../InviteFriendModal'

const mocks = vi.hoisted(() => ({ friends: vi.fn(), invite: vi.fn(), refresh: vi.fn() }))
vi.mock('@/app/actions/social', () => ({ getFriends: mocks.friends }))
vi.mock('@/app/actions/trips', () => ({ inviteUserToTrip: mocks.invite }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('@/components/ui/Modal', () => ({ Modal: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) => isOpen ? <div>{children}</div> : null }))

const props = { isOpen: true, onClose: vi.fn(), tripId: 'trip-one', currentUserId: 'owner' }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.friends.mockResolvedValue({ success: true, data: [{ id: 'friend', fullName: 'Maya', username: 'maya', avatarUrl: null }] })
  mocks.invite.mockResolvedValue({ success: true })
})

describe('friend invitations', () => {
  it('recovers from a failed friend request without treating failure as an empty list', async () => {
    mocks.friends.mockRejectedValueOnce(new Error('offline'))
    render(<InviteFriendModal {...props} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load')
    await userEvent.click(screen.getByRole('button', { name: 'Retry loading friends' }))
    expect(await screen.findByRole('button', { name: 'Invite Maya' })).toBeEnabled()
  })

  it('preserves per-friend failure and prevents sending a successful invitation twice', async () => {
    mocks.invite.mockResolvedValueOnce({ success: false, error: 'Please try later' })
    render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try later')
    expect(mocks.refresh).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Invite Maya' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invited Maya' })).toBeDisabled())
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(mocks.invite).toHaveBeenCalledTimes(2)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('keeps successful invitations scoped to their trip', async () => {
    const { rerender } = render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invited Maya' })).toBeDisabled())
    rerender(<InviteFriendModal {...props} tripId="trip-two" />)
    await userEvent.click(screen.getByRole('button', { name: 'Invite Maya' }))
    expect(mocks.invite).toHaveBeenLastCalledWith('trip-two', 'friend', 'owner')
  })
})
