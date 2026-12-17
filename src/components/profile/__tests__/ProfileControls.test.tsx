import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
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
  storageRemove: vi.fn(),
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
    mocks.storageRemove.mockResolvedValue({ error: null })
    mocks.bucket.mockReturnValue({ upload: mocks.upload, getPublicUrl: mocks.publicUrl, remove: mocks.storageRemove })
  })
  const initial = {
    username: 'explorer',
    fullName: 'Trail Explorer',
    bio: 'Hiker',
    avatarUrl: null,
    location: 'Toronto',
  }
  it('associates a password mismatch with confirmation and clears it after correction', async () => {
    render(<PasswordForm actorId="owner" />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    const confirmation = screen.getByLabelText('Confirm Password')
    await userEvent.type(confirmation, 'different123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    expect(await screen.findByRole('alert')).toHaveTextContent("Passwords don't match")
    expect(confirmation).toHaveAccessibleDescription("Passwords don't match")
    expect(confirmation).toHaveAttribute('aria-invalid', 'true')
    expect(mocks.password).not.toHaveBeenCalled()
    await userEvent.clear(confirmation)
    await userEvent.type(confirmation, 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledWith('password123', 'owner'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(confirmation).toHaveAttribute('aria-invalid', 'false')
    expect(confirmation).not.toHaveAttribute('aria-describedby')
    expect(confirmation).toHaveValue('')
  })
  it('associates profile validation errors and permits saving corrected values', async () => {
    render(<ProfileForm actorId="owner" initialData={initial} />)
    const name = screen.getByLabelText('Display Name')
    const location = screen.getByLabelText('Location')
    const bio = screen.getByLabelText('Bio')
    fireEvent.change(name, { target: { value: 'A' } })
    fireEvent.change(location, { target: { value: 'x'.repeat(101) } })
    fireEvent.change(bio, { target: { value: 'x'.repeat(301) } })
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }))
    await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(3))
    expect(name).toHaveAccessibleDescription('Name must be at least 2 characters')
    expect(location).toHaveAccessibleDescription('Location must be less than 100 characters')
    expect(bio).toHaveAccessibleDescription('Bio must be less than 300 characters')
    for (const input of [name, location, bio]) expect(input).toHaveAttribute('aria-invalid', 'true')
    expect(mocks.profile).not.toHaveBeenCalled()
    fireEvent.change(name, { target: { value: 'Alex' } })
    fireEvent.change(location, { target: { value: 'Toronto' } })
    fireEvent.change(bio, { target: { value: 'Hiker' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }))
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith({ fullName: 'Alex', location: 'Toronto', bio: 'Hiker', avatarUrl: '' }, 'owner'))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    for (const input of [name, location, bio]) {
      expect(input).toHaveAttribute('aria-invalid', 'false')
      expect(input).not.toHaveAttribute('aria-describedby')
    }
  })
  it('starts a fresh draft when the profile account changes', () => {
    const view = render(<ProfileForm initialData={initial} />)
    view.rerender(<ProfileForm initialData={{ ...initial, username: 'other', fullName: 'Other Explorer', bio: 'New bio' }} />)
    expect(screen.getByLabelText('Display Name')).toHaveValue('Other Explorer')
    expect(screen.getByLabelText('Bio')).toHaveValue('New bio')
  })
  it('keeps a late avatar out of a different account and discards the unused object', async () => {
    let finish!: (value: { error: null }) => void
    mocks.upload.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const view = render(<ProfileForm initialData={initial} />)
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'avatar.png', { type: 'image/png' }))
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1))
    view.rerender(<ProfileForm initialData={{ ...initial, username: 'other', fullName: 'Other Explorer', avatarUrl: 'https://example.com/other.jpg' }} />)
    mocks.success.mockClear()
    await act(async () => finish({ error: null }))
    expect(screen.getByRole('img', { name: 'Avatar preview' })).toHaveAttribute('src', 'https://example.com/other.jpg')
    expect(screen.getByRole('button', { name: 'Save Profile' })).toBeEnabled()
    expect(mocks.storageRemove).toHaveBeenCalledWith([mocks.upload.mock.calls[0][0]])
    expect(mocks.success).not.toHaveBeenCalled()
  })
  it('makes the avatar picker reachable by keyboard', async () => {
    render(<ProfileForm initialData={initial} />)
    await userEvent.tab()
    expect(screen.getByLabelText(/Change Avatar/)).toHaveFocus()
    expect(screen.getByLabelText(/Change Avatar/)).not.toHaveClass('hidden')
  })
  it('locks profile fields and avatar upload while a save is pending, then preserves edits on failure', async () => {
    let finish!: (value: { error: string }) => void
    mocks.profile.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = render(<ProfileForm initialData={initial} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }))
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('Display Name')).toBeDisabled()
    expect(screen.getByLabelText('Bio')).toBeDisabled()
    expect(screen.getByLabelText(/Change Avatar/)).toBeDisabled()
    fireEvent.submit(view.container.querySelector('form')!)
    await act(async () => {})
    expect(mocks.profile).toHaveBeenCalledTimes(1)
    await act(async () => finish({ error: 'Try again' }))
    expect(screen.getByLabelText('Display Name')).toBeEnabled()
    expect(screen.getByLabelText('Display Name')).toHaveValue('Trail Explorer')
    expect(mocks.refresh).not.toHaveBeenCalled()
  })
  it('rejects profile submission while an avatar upload is still pending', async () => {
    let finish!: (value: { error: null }) => void
    mocks.upload.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = render(<ProfileForm initialData={initial} />)
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'avatar.png', { type: 'image/png' }))
    await waitFor(() => expect(mocks.upload).toHaveBeenCalledTimes(1))
    fireEvent.submit(view.container.querySelector('form')!)
    await act(async () => {})
    expect(mocks.profile).not.toHaveBeenCalled()
    await act(async () => finish({ error: null }))
    expect(screen.getByRole('button', { name: 'Save Profile' })).toBeEnabled()
  })
  it('locks passwords during an update and allows a retry without losing input', async () => {
    let finish!: (value: { error: string }) => void
    mocks.password.mockImplementation(() => new Promise(resolve => { finish = resolve }))
    const view = render(<PasswordForm />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledTimes(1))
    expect(screen.getByLabelText('New Password')).toBeDisabled()
    expect(screen.getByLabelText('Confirm Password')).toBeDisabled()
    fireEvent.submit(view.container.querySelector('form')!)
    await act(async () => {})
    expect(mocks.password).toHaveBeenCalledTimes(1)
    await act(async () => finish({ error: 'Try again' }))
    expect(screen.getByLabelText('New Password')).toBeEnabled()
    expect(screen.getByLabelText('New Password')).toHaveValue('password123')
  })
  it('clears the password draft when the profile account changes', async () => {
    const view = render(<PasswordForm actorId="owner" />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'password123')
    view.rerender(<PasswordForm actorId="other" />)
    expect(screen.getByLabelText('New Password')).toHaveValue('')
    expect(screen.getByLabelText('Confirm Password')).toHaveValue('')
  })
  it.each(['success', 'failure', 'rejection'])('ignores a late password %s after switching accounts', async outcome => {
    let finish!: (value: { success?: boolean; error?: string }) => void
    let reject!: (error: Error) => void
    mocks.password.mockImplementationOnce(() => new Promise((resolve, fail) => { finish = resolve; reject = fail }))
    const view = render(<PasswordForm actorId="owner" />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledTimes(1))
    view.rerender(<PasswordForm actorId="other" />)
    await userEvent.type(screen.getByLabelText('New Password'), 'newpassword123')
    await act(async () => {
      if (outcome === 'rejection') reject(new Error('offline'))
      else finish(outcome === 'success' ? { success: true } : { error: 'Expired session' })
    })
    expect(mocks.success).not.toHaveBeenCalled()
    expect(mocks.error).not.toHaveBeenCalled()
    expect(screen.getByLabelText('New Password')).toHaveValue('newpassword123')
    expect(screen.getByRole('button', { name: 'Update Password' })).toBeEnabled()
  })
  it('binds profile saves to the displayed account', async () => {
    render(<ProfileForm actorId="displayed-owner" initialData={initial} />)
    await userEvent.click(screen.getByRole('button', { name: 'Save Profile' }))
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'Trail Explorer' }), 'displayed-owner'))
  })
  it('does not upload an avatar under a different signed-in account', async () => {
    render(<ProfileForm actorId="displayed-owner" initialData={initial} />)
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'avatar.png', { type: 'image/png' }))
    await waitFor(() => expect(mocks.error).toHaveBeenCalledWith('Failed to upload image'))
    expect(mocks.upload).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Display Name')).toHaveValue('Trail Explorer')
  })
  it('binds password changes to the displayed account', async () => {
    render(<PasswordForm actorId="displayed-owner" />)
    await userEvent.type(screen.getByLabelText('New Password'), 'password123')
    await userEvent.type(screen.getByLabelText('Confirm Password'), 'password123')
    await userEvent.click(screen.getByRole('button', { name: 'Update Password' }))
    await waitFor(() => expect(mocks.password).toHaveBeenCalledWith('password123', 'displayed-owner'))
  })
  it('saves profile changes and refreshes the page', async () => {
    render(<ProfileForm initialData={initial} />)
    const name = screen.getByLabelText('Display Name')
    await userEvent.clear(name)
    await userEvent.type(name, 'New Name')
    await userEvent.click(screen.getByRole('button', { name: /Save/i }))
    await waitFor(() =>
      expect(mocks.profile).toHaveBeenCalledWith(
        expect.objectContaining({ fullName: 'New Name', bio: 'Hiker', location: 'Toronto' }), undefined,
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
    await waitFor(() => expect(mocks.profile).toHaveBeenCalledWith(expect.objectContaining({ avatarUrl: publicUrl }), undefined))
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
  it('shows a failed avatar fallback and permits a new uploaded preview', async () => {
    render(<ProfileForm initialData={{ ...initial, avatarUrl: 'https://example.com/missing.png' }} />)
    fireEvent.error(screen.getByAltText('Avatar preview'))
    expect(screen.getByRole('status')).toHaveTextContent('Avatar unavailable')
    expect(screen.queryByAltText('Avatar preview')).not.toBeInTheDocument()
    expect(screen.getByLabelText(/Change Avatar/)).toBeEnabled()
    await userEvent.upload(screen.getByLabelText(/Change Avatar/), new File(['image'], 'new.png', { type: 'image/png' }))
    const preview = await screen.findByAltText('Avatar preview')
    expect(preview).toHaveAttribute('src', `https://example.com/avatars/${mocks.upload.mock.calls[0][0]}`)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
    expect(mocks.profile).not.toHaveBeenCalled()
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
    await waitFor(() => expect(mocks.password).toHaveBeenCalledWith('password123', undefined))
    expect(screen.getByLabelText('New Password')).toHaveValue('')
  })
  it.each(['Light', 'Dark', 'System'])('changes appearance to %s', async (value) => {
    render(<SettingsView />)
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${value}$`, 'i') }))
    expect(mocks.setTheme).toHaveBeenCalledWith(value.toLowerCase())
  })
  it('binds deletion confirmation to the displayed account', async () => {
    render(<SettingsView actorId="displayed-owner" />)
    await userEvent.click(screen.getByRole('button', { name: 'Delete Account' }))
    await userEvent.click(screen.getByRole('button', { name: 'Yes, Delete My Account' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('displayed-owner'))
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
