import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ProfileForm } from '@/components/profile/profile-form'
import { PasswordForm } from '@/components/profile/password-form'
import { SettingsView } from '@/app/dashboard/settings/SettingsView'

const mocks = vi.hoisted(() => ({
  profile: vi.fn(),
  password: vi.fn(),
  remove: vi.fn(),
  refresh: vi.fn(),
  setTheme: vi.fn(),
  error: vi.fn(),
  success: vi.fn(),
}))
vi.mock('@/app/dashboard/profile/actions', () => ({
  updateProfile: mocks.profile,
  updatePassword: mocks.password,
}))
vi.mock('@/app/actions/user', () => ({ deleteAccount: mocks.remove }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'system', setTheme: mocks.setTheme }) }))
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: mocks.success } }))
vi.mock('@/lib/supabase/client', () => ({ createClient: vi.fn() }))
describe('profile and account controls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.profile.mockResolvedValue({ success: true })
    mocks.password.mockResolvedValue({ success: true })
    mocks.remove.mockResolvedValue({ success: false, error: 'Deletion unavailable' })
  })
  const initial = {
    username: 'explorer',
    fullName: 'Trail Explorer',
    bio: 'Hiker',
    avatarUrl: null,
    location: 'Toronto',
  }
  it('saves profile changes and refreshes the page', async () => {
    render(<ProfileForm initialData={initial} />)
    const name = screen.getByLabelText('Display Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'New Name')
    await userEvent.click(screen.getByRole('button', { name: /Save/i }))
    await waitFor(() =>
      expect(mocks.profile).toHaveBeenCalledWith(
        expect.objectContaining({ fullName: 'New Name', bio: 'Hiker', location: 'Toronto' }),
      ),
    )
    expect(mocks.refresh).toHaveBeenCalled()
  })
  it('keeps profile edits on a backend failure', async () => {
    mocks.profile.mockResolvedValue({ error: 'Profile unavailable' })
    render(<ProfileForm initialData={initial} />)
    await userEvent.click(screen.getByRole('button', { name: /Save/i }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Profile unavailable'))
    expect(screen.getByLabelText('Display Name')).toHaveValue('Trail Explorer')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
  it('rejects mismatched passwords before submitting', async () => {
    render(<PasswordForm />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'different123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    expect(await screen.findByText("Passwords don't match")).toBeInTheDocument()
    expect(mocks.password).not.toHaveBeenCalled()
  })
  it('submits a valid password and clears it after success', async () => {
    render(<PasswordForm />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledWith('password123'))
    expect(screen.getByLabelText('New Password')).toHaveValue('')
  })
  it.each(['Light', 'Dark', 'System'])('changes appearance to %s', async (value) => {
    render(<SettingsView />)
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${value}$`, 'i') }))
    expect(mocks.setTheme).toHaveBeenCalledWith(value.toLowerCase())
  })
  it('allows cancellation and surfaces an account-deletion failure', async () => {
    render(<SettingsView />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(mocks.remove).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, Delete My Account' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Deletion unavailable'))
  })
})
