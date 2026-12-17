import { beforeEach, expect, it, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import AppError from '@/app/error'
import DashboardLayout from '@/app/dashboard/layout'
import MarketplaceLayout from '@/app/marketplace/layout'
const mocks = vi.hoisted(() => ({ user: vi.fn() }))
vi.mock('@/lib/server-session', () => ({ getCurrentUser: mocks.user }))
vi.mock('@/components/layout/AppHeader', () => ({ AppHeader: () => <div>Header</div> }))
vi.mock('@/components/layout/Sidebar', () => ({ Sidebar: () => <div>Sidebar</div> }))
vi.mock('@/components/layout/BottomNav', () => ({ BottomNav: () => <div>Navigation</div> }))
vi.mock('next/navigation', async () => ({
  ...await vi.importActual<typeof import('next/navigation')>('next/navigation'),
  redirect: (path: string) => { throw new Error(`redirect:${path}`) },
}))
beforeEach(() => vi.clearAllMocks())
it('lets session outages reach the parent retry boundary from the dashboard layout', async () => {
  mocks.user.mockRejectedValue(new Error('Authentication is temporarily unavailable. Please try again.'))
  await expect(DashboardLayout({ children: <div>Private content</div> })).rejects.toThrow('Authentication is temporarily unavailable')
})
it('keeps confirmed missing sessions on the login path', async () => {
  mocks.user.mockResolvedValue(null)
  await expect(DashboardLayout({ children: <div>Private content</div> })).rejects.toThrow('redirect:/login')
})
it('renders generic root recovery copy and retries without exposing provider details', () => {
  const reset = vi.fn()
  render(<AppError reset={reset} />)
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(reset).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('link', { name: 'Browse used gear' })).toHaveAttribute('href', '/marketplace')
})
it('keeps public marketplace content available when session verification fails', async () => {
  mocks.user.mockRejectedValue(new Error('provider outage'))
  render(await MarketplaceLayout({ children: <div>Public gear</div> }))
  expect(screen.getByText('Public gear')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Account' })).toHaveAttribute('href', '/dashboard')
  expect(screen.queryByRole('link', { name: 'Sign in' })).not.toBeInTheDocument()
})
it.each([
  'NEXT_REDIRECT;replace;/login;307;',
  'NEXT_HTTP_ERROR_FALLBACK;404',
])('preserves marketplace framework control flow for %s', async digest => {
  const signal = Object.assign(new Error('framework control flow'), { digest })
  mocks.user.mockRejectedValue(signal)
  await expect(MarketplaceLayout({ children: <div>Public gear</div> })).rejects.toBe(signal)
})
it('personalizes the marketplace after a verified session', async () => {
  mocks.user.mockResolvedValue({ id: 'actor' })
  render(await MarketplaceLayout({ children: <div>Public gear</div> }))
  expect(screen.getByRole('link', { name: 'My listings' })).toHaveAttribute('href', '/dashboard/marketplace')
})
