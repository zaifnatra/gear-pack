import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AIChat } from '../AIChat'
const mocks = vi.hoisted(() => ({ history: vi.fn(), send: vi.fn(), replace: vi.fn(), refresh: vi.fn() }))
vi.mock('@/app/actions/ai-chat', () => ({ getChatHistory: mocks.history, sendAIMessage: mocks.send }))
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams('chat=open&keep=yes'), usePathname: () => '/dashboard/trips', useRouter: () => ({ replace: mocks.replace, refresh: mocks.refresh }) }))
describe('assistant recovery and dismissal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.history.mockResolvedValue([])
    mocks.send.mockResolvedValue({ message: 'A test response', isJSON: false })
    Element.prototype.scrollIntoView = vi.fn()
  })
  it('closes on an outside click while preserving other URL parameters', async () => {
    render(<AIChat isPaid />)
    await screen.findByText(/Hi! I'm PackBot/)
    fireEvent.mouseDown(screen.getByPlaceholderText('Type a message...'))
    expect(mocks.replace).not.toHaveBeenCalled()
    fireEvent.mouseDown(document.body)
    expect(mocks.replace).toHaveBeenCalledWith('/dashboard/trips?keep=yes', { scroll: false })
  })
  it('closes on Escape', () => {
    render(<AIChat isPaid={false} />)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(mocks.replace).toHaveBeenCalledWith('/dashboard/trips?keep=yes', { scroll: false })
  })
  it('retries failed history before permitting a new message', async () => {
    mocks.history.mockRejectedValueOnce(new Error('Temporary failure')).mockResolvedValueOnce([{ role: 'assistant', message: 'Recovered history', isJSON: false }])
    render(<AIChat isPaid />)
    await screen.findByText('Could not load your conversation.')
    expect(screen.getByPlaceholderText('Type a message...')).toBeDisabled()
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await screen.findByText('Recovered history')
    expect(screen.getByPlaceholderText('Type a message...')).toBeEnabled()
    expect(mocks.history).toHaveBeenCalledTimes(2)
  })
  it('retains a failed message draft for retry and exposes a labeled send button', async () => {
    mocks.send.mockRejectedValueOnce(new Error('Interrupted')).mockResolvedValueOnce({ message: 'Recovered reply', isJSON: false })
    render(<AIChat isPaid />)
    await screen.findByText(/Hi! I'm PackBot/)
    await userEvent.type(screen.getByPlaceholderText('Type a message...'), 'Check my crew')
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await waitFor(() => expect(screen.getByPlaceholderText('Type a message...')).toHaveValue('Check my crew'))
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    await screen.findByText('Recovered reply')
  })
  it('does not advertise an unavailable upgrade or fetch paid history for disabled accounts', () => {
    render(<AIChat isPaid={false} />)
    expect(screen.getByText('PackBot isn’t enabled for this account')).toBeVisible()
    expect(screen.queryByText(/Upgrade your plan/)).not.toBeInTheDocument()
    expect(mocks.history).not.toHaveBeenCalled()
  })
})
