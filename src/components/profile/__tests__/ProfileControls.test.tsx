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
  getUser: vi.fn(),
  upload: vi.fn(),
  publicUrl: vi.fn(),
  bucket: vi.fn(),
}))
vi.mock('@/app/dashboard/profile/actions', () => ({
  updateProfile: mocks.profile,
  updatePassword: mocks.password,
}))
vi.mock('@/app/actions/user', () => ({ deleteAccount: mocks.remove }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))
vi.mock('next-themes', () => ({ useTheme: () => ({ theme: 'system', setTheme: mocks.setTheme }) }))
vi.mock('sonner', () => ({ toast: { error: mocks.error, success: mocks.success } }))
vi.mock('@/lib/supabase/client', () => ({
  createClient: () => ({
    auth: { getUser: mocks.getUser },
    storage: { from: mocks.bucket },
  }),
}))
describe('profile and account controls', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.profile.mockResolvedValue({ success: true })
    mocks.password.mockResolvedValue({ success: true })
    mocks.remove.mockResolvedValue({ success: false, error: 'Deletion unavailable' })
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'avatar-owner' } }, error: null })
    mocks.upload.mockResolvedValue({ error: null })
    mocks.publicUrl.mockImplementation((path: string) => ({ data: { publicUrl: `https://example.com/avatars/${path}` } }))
    mocks.bucket.mockReturnValue({ upload: mocks.upload, getPublicUrl: mocks.publicUrl })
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
  it('uploads an avatar into the authenticated owner folder and saves its public URL', async () => {
    render(<ProfileForm initialData={initial} />)
    const file = new File(['image'], 'misleading.exe', { type: 'image/png' })
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), file)
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledWith(
      expect.stringMatching(/^avatar-owner\/[\w-]+\.png$/), file,
      { contentType: 'image/png', upsert: false },
    ))
    expect(mocks.bucket).toHaveBeenCalledWith('avatars')
    const publicUrl = `https://example.com/avatars/${mocks.upload.mock.calls[0][0]}`
    expect(screen.getByAltText('Avatar preview')).toHaveAttribute('src', publicUrl)
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }))
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith(expect.objectContaining({ avatarUrl: publicUrl })))
  })
  it('does not upload an avatar after the session expires', async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null }, error: null })
    render(<ProfileForm initialData={initial} />)
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'avatar.png', { type: 'image/png' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Failed to upload image'))
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(screen.getByLabelText(/Change Avatar/)).not.toBeDisabled()
  })
  it('keeps the existing avatar and allows retry when storage rejects the upload', async () => {
    mocks.upload.mockResolvedValue({ error: { message: 'Storage unavailable' } })
    render(<ProfileForm initialData={{ ...initial, avatarUrl: 'https://example.com/original.png' }} />)
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'avatar.png', { type: 'image/png' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Failed to upload image'))
    expect(screen.getByAltText('Avatar preview')).toHaveAttribute('src', 'https://example.com/original.png')
    expect(screen.getByLabelText(/Change Avatar/)).not.toBeDisabled()
    expect(mocks.publicUrl).not.toHaveBeenCalled()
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
