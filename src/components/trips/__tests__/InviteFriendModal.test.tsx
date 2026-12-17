import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { InviteFriendModal } from '../InviteFriendModal'

const mocks = vi.hoisted(() => ({ friends: vi.fn(), invite: vi.fn(), refresh: vi.fn() }))
vi.mock('@/app/actions/social', () => ({ getFriends: mocks.friends }))
vi.mock('@/app/actions/trips', () => ({ inviteUserToTrip: mocks.invite }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('@/components/ui/Modal', () => ({ Modal: ({ isOpen, onClose, children }: { isOpen: boolean; onClose: () => void; children: React.ReactNode }) => isOpen ? <div><button onClick={onClose}>Close dialog</button>{children}</div> : null }))

const props = { isOpen: true, onClose: vi.fn(), tripId: 'trip-one', currentUserId: 'owner' }
beforeEach(() => {
  vi.clearAllMocks()
  mocks.friends.mockResolvedValue({ success: true, data: [{ id: 'friend', fullName: 'Maya', username: 'maya', avatarUrl: null }] })
  mocks.invite.mockResolvedValue({ success: true })
})

describe('friend invitations', () => {
  it.each(['FORBIDDEN', 'CONFLICT'])('hides cached friends while refreshing after %s and removes unavailable targets', async (code) => {
    let finish!: (value: unknown) => void
    mocks.friends.mockResolvedValueOnce({ success: true, data: [{ id: 'friend', fullName: 'Maya', username: 'maya', avatarUrl: null }] })
      .mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    mocks.invite.mockResolvedValueOnce({ success: false, code, error: 'This invitation is unavailable.' })
    render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading friends')
    await act(async () => finish({ success: true, data: [] }))
    expect(screen.getByText(/No friends to invite/)).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent('This invitation is unavailable.')
    expect(mocks.invite).toHaveBeenCalledTimes(1)
  })
  it('keeps a denied target disabled when fresh friendship still exists', async () => {
    mocks.invite.mockResolvedValueOnce({ success: false, code: 'FORBIDDEN', error: 'Blocked by the trip organizer.' })
    render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await waitFor(() => expect(mocks.friends).toHaveBeenCalledTimes(2))
    const invite = await screen.findByRole('button', { name: 'Invite Maya' })
    expect(invite).toBeDisabled()
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(screen.getByRole('alert')).toHaveTextContent('Blocked by the trip organizer.')
    await userEvent.click(invite)
    expect(mocks.invite).toHaveBeenCalledTimes(1)
  })
  it('keeps cached actions hidden after a refresh outage and preserves denial on load retry', async () => {
    mocks.friends.mockResolvedValueOnce({ success: true, data: [{ id: 'friend', fullName: 'Maya', username: 'maya', avatarUrl: null }] })
      .mockRejectedValueOnce(new Error('offline'))
    mocks.invite.mockResolvedValueOnce({ success: false, code: 'CONFLICT', error: 'Participant no longer invited.' })
    render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await screen.findByRole('button', { name: 'Retry loading friends' })
    expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry loading friends' }))
    expect(await screen.findByRole('button', { name: 'Invite Maya' })).toBeDisabled()
  })
  it.each(['UNAUTHENTICATED', 'NOT_FOUND'])('clears all invitation actions on %s', async (code) => {
    mocks.invite.mockResolvedValueOnce({ success: false, code, error: 'Invitation access unavailable.' })
    const tripId = "trip/with ?#"
    render(<InviteFriendModal {...props} tripId={tripId} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Invitation access unavailable.')
    expect(screen.getByRole('link', { name: code === 'UNAUTHENTICATED' ? 'Sign in' : 'Back to trips' })).toHaveAttribute('href', code === 'UNAUTHENTICATED' ? '/login?next=%2Fdashboard%2Ftrips%2Ftrip%252Fwith%2520%253F%2523' : '/dashboard/trips')
    expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
    expect(screen.queryByText(/No friends to invite/)).not.toBeInTheDocument()
  })
  it.each(['UNAUTHENTICATED', 'NOT_FOUND'])('rechecks %s recovery on reopening without assuming trip access', async (code) => {
    let finish!: (value: unknown) => void
    mocks.invite.mockResolvedValueOnce({ success: false, code, error: 'Invitation access unavailable.' })
    const view = render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await screen.findByRole('alert')
    view.rerender(<InviteFriendModal {...props} isOpen={false} />)
    mocks.friends.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    view.rerender(<InviteFriendModal {...props} />)
    expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
    await act(async () => finish({ success: true, data: [{ id: 'friend', fullName: 'Maya', username: 'maya', avatarUrl: null }] }))
    if (code === 'UNAUTHENTICATED') {
      expect(screen.getByRole('button', { name: 'Invite Maya' })).toBeEnabled()
      expect(screen.queryByRole('alert')).not.toBeInTheDocument()
      await userEvent.click(screen.getByRole('button', { name: 'Invite Maya' }))
      await waitFor(() => expect(screen.getByRole('button', { name: 'Invited Maya' })).toBeDisabled())
    } else {
      expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
      expect(screen.getByRole('alert')).toHaveTextContent('Invitation access unavailable.')
      expect(mocks.invite).toHaveBeenCalledTimes(1)
    }
  })
  it('keeps an invitation dialog open while sending and retains failures for retry', async () => {
    let finish!: (value: { success: false; error: string }) => void
    mocks.invite.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const close = vi.fn()
    render(<InviteFriendModal {...props} onClose={close} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await userEvent.click(screen.getByRole('button', { name: 'Close dialog' }))
    expect(close).not.toHaveBeenCalled()
    await act(async () => finish({ success: false, error: 'Try again' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Try again')
    expect(screen.getByRole('button', { name: 'Invite Maya' })).toBeEnabled()
  })
  it('hides cached friends on reopening until a fresh load confirms access', async () => {
    const view = render(<InviteFriendModal {...props} />)
    await screen.findByRole('button', { name: 'Invite Maya' })
    view.rerender(<InviteFriendModal {...props} isOpen={false} />)
    let finish!: (value: { success: true; data: [] }) => void
    mocks.friends.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    view.rerender(<InviteFriendModal {...props} />)
    expect(screen.queryByRole('button', { name: 'Invite Maya' })).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Loading friends')
    await act(async () => finish({ success: true, data: [] }))
    expect(screen.getByText(/No friends to invite/)).toBeInTheDocument()
  })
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

  it('recovers a lost invitation response on retry', async () => {
    mocks.invite.mockRejectedValueOnce(new Error('Lost response')).mockResolvedValueOnce({ success: true });
    render(<InviteFriendModal {...props} />);
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Please try again');
    await userEvent.click(screen.getByRole('button', { name: 'Invite Maya' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invited Maya' })).toBeDisabled());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(mocks.invite).toHaveBeenCalledTimes(2);
    expect(mocks.refresh).toHaveBeenCalledTimes(1);
  });

  it('keeps successful invitations scoped to their trip', async () => {
    const { rerender } = render(<InviteFriendModal {...props} />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    await waitFor(() => expect(screen.getByRole('button', { name: 'Invited Maya' })).toBeDisabled())
    rerender(<InviteFriendModal {...props} tripId="trip-two" />)
    await userEvent.click(await screen.findByRole('button', { name: 'Invite Maya' }))
    expect(mocks.invite).toHaveBeenLastCalledWith('trip-two', 'friend', 'owner')
  })
})
