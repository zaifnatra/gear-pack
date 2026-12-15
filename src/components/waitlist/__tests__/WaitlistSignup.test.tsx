import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WaitlistSignup } from '@/components/waitlist/WaitlistSignup'

const mocks = vi.hoisted(() => ({ count: vi.fn(), join: vi.fn() }))
vi.mock('@/app/actions/waitlist', () => ({ getWaitlistCount: mocks.count, joinWaitlist: mocks.join }))
describe('waitlist submission and polling', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.count.mockResolvedValue(12)
    mocks.join.mockResolvedValue({ success: true, message: "You're on the waitlist.", count: 13 })
  })
  afterEach(() => vi.restoreAllMocks())

  it('provides a visible Join button and confirms a successful submission', async () => {
    render(<WaitlistSignup initialCount={12} />)
    expect(screen.getByRole('button', { name: 'Join waitlist' })).toHaveTextContent('Join')
    await userEvent.type(screen.getByLabelText('Email address'), 'hiker@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Join waitlist' }))
    expect(await screen.findByRole('status')).toHaveTextContent("You're on the waitlist.")
    const submitted = mocks.join.mock.calls[0][1] as FormData
    expect(submitted.get('email')).toBe('hiker@example.com')
  })

  it('preserves the email and allows retry after a rejected submission', async () => {
    mocks.join.mockRejectedValueOnce(new Error('Connection interrupted'))
    render(<WaitlistSignup initialCount={12} />)
    await userEvent.type(screen.getByLabelText('Email address'), 'hiker@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Join waitlist' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not join the waitlist. Please try again.')
    expect(screen.getByLabelText('Email address')).toHaveValue('hiker@example.com')
    await userEvent.click(screen.getByRole('button', { name: 'Join waitlist' }))
    expect(await screen.findByRole('status')).toHaveTextContent("You're on the waitlist.")
  })

  it('retains the confirmed count when polling fails', async () => {
    mocks.count.mockRejectedValue(new Error('Offline'))
    render(<WaitlistSignup initialCount={12} />)
    await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(1))
    expect(screen.getByText('12')).toBeInTheDocument()
  })

  it('pauses count requests in a hidden tab and resumes when visible', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    render(<WaitlistSignup initialCount={12} />)
    expect(mocks.count).not.toHaveBeenCalled()
    visibility.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(1))
  })

  it('does not overlap count requests when a poll fires during an existing request', async () => {
    let finish!: (value: number) => void
    let poll!: () => void
    vi.spyOn(window, 'setInterval').mockImplementation((handler) => { poll = handler as () => void; return 999 as unknown as ReturnType<typeof window.setInterval> })
    mocks.count.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    render(<WaitlistSignup initialCount={12} />)
    act(() => poll())
    expect(mocks.count).toHaveBeenCalledTimes(1)
    await act(async () => finish(12))
    act(() => poll())
    await waitFor(() => expect(mocks.count).toHaveBeenCalledTimes(2))
  })
})
