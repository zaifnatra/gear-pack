import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ChatInterface } from '@/components/social/ChatInterface'

const mocks = vi.hoisted(() => ({ conversations: vi.fn(), messages: vi.fn(), friends: vi.fn(), send: vi.fn(), edit: vi.fn(), archive: vi.fn(), create: vi.fn(), error: vi.fn() }))
vi.mock('@/app/actions/messages', () => ({ getConversations: mocks.conversations, getMessages: mocks.messages, sendMessage: mocks.send, editMessage: mocks.edit, archiveConversation: mocks.archive, createConversation: mocks.create, markAsRead: vi.fn().mockResolvedValue({ success: true }), deleteMessage: vi.fn(), reactToMessage: vi.fn() }))
vi.mock('@/app/actions/social', () => ({ getFriends: mocks.friends }))
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: vi.fn() } }))

const conversation = { id: 'chat', name: 'Weekend crew', isGroup: true, updatedAt: new Date(), createdAt: new Date(), tripId: null, participants: [{ id: 'member', userId: 'owner', conversationId: 'chat', lastReadAt: new Date(), isArchived: false, joinedAt: new Date(), user: { id: 'owner', username: 'owner', fullName: 'Owner', avatarUrl: null } }], messages: [] }
describe('chat controls', () => {
  beforeEach(() => { vi.clearAllMocks(); Element.prototype.scrollIntoView = vi.fn(); mocks.conversations.mockResolvedValue({ success: true, data: [conversation] }); mocks.messages.mockResolvedValue({ success: true, data: [] }); mocks.friends.mockResolvedValue({ success: true, data: [{ id: 'friend', username: 'alex', fullName: 'Alex', avatarUrl: null }] }); mocks.send.mockResolvedValue({ success: true }); mocks.archive.mockResolvedValue({ success: true }); mocks.create.mockResolvedValue({ success: true, data: conversation }) })

  it('opens the conversation selected by the trip-chat link', async () => {
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />)
    expect(await screen.findByLabelText('Message')).toBeInTheDocument()
    await waitFor(() => expect(mocks.messages).toHaveBeenCalledWith('chat'))
  })

  it('preserves the draft when sending fails and clears it only after success', async () => {
    mocks.send.mockResolvedValueOnce({ success: false, error: 'Could not send' })
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />)
    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Meet at the trailhead')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Could not send'))
    expect(input).toHaveValue('Meet at the trailhead')
    expect(input).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(input).toHaveValue(''))
  })

  it('keeps the draft when the request rejects', async () => {
    mocks.send.mockRejectedValueOnce(new Error('offline'))
    render(<ChatInterface currentUserId="owner" initialConversationId="chat" />)
    const input = await screen.findByLabelText('Message')
    await userEvent.type(input, 'Saved draft')
    await userEvent.click(screen.getByRole('button', { name: 'Send message' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalled())
    expect(input).toHaveValue('Saved draft')
  })

  it('allows keyboard selection of a friend for a new conversation', async () => {
    render(<ChatInterface currentUserId="owner" />)
    await userEvent.click(await screen.findByRole('button', { name: 'New conversation' }))
    const friend = await screen.findByRole('button', { name: /Alex/ })
    friend.focus()
    await userEvent.keyboard('{Enter}')
    expect(friend).toHaveAttribute('aria-pressed', 'true')
    await userEvent.click(screen.getByRole('button', { name: 'Start Chat (1)' }))
    await waitFor(() => expect(mocks.create).toHaveBeenCalledWith('owner', ['friend'], ''))
  })
})
