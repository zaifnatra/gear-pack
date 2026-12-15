import { expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { SettingsView } from '@/app/dashboard/settings/SettingsView'
const mocks = vi.hoisted(() => ({ remove: vi.fn(), error: vi.fn() }))
vi.mock('@/app/actions/user', () => ({ deleteAccount: mocks.remove }))
vi.mock('sonner', () => ({ toast: { error: mocks.error } }))
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'light', setTheme: vi.fn() }) }))
it('recovers from an interrupted deletion action and allows retry', async () => {
  mocks.remove.mockRejectedValueOnce(new Error('Disconnected')).mockResolvedValueOnce({ error: 'Retry failed safely' })
  render(<SettingsView />)
  await userEvent.click(screen.getByRole('button', { name: /^Delete Account$/ }))
  await userEvent.click(screen.getByRole('button', { name: 'Yes, Delete My Account' }))
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Could not finish account deletion. Please try again.'))
  await userEvent.click(screen.getByRole('button', { name: 'Yes, Delete My Account' }))
  await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Retry failed safely'))
})
