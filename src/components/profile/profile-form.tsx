'use client'

import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { updateProfile } from '@/app/dashboard/profile/actions'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

const ProfileSchema = z.object({
    fullName: z.string().min(2, "Name must be at least 2 characters").max(50).optional().or(z.literal("")),
    bio: z.string().max(300, "Bio must be less than 300 characters").optional().or(z.literal("")),
    avatarUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
    location: z.string().max(100, "Location must be less than 100 characters").optional().or(z.literal("")),
})

type ProfileFormValues = z.infer<typeof ProfileSchema>

interface ProfileFormProps {
    actorId?: string
    initialData: {
        fullName: string | null
        bio: string | null
        avatarUrl: string | null
        username: string
        location: string | null
    }
}

export function ProfileForm({ initialData, actorId }: ProfileFormProps) {
    return <ProfileFormSession key={actorId || initialData.username} initialData={initialData} actorId={actorId} />
}

function ProfileFormSession({ initialData, actorId }: ProfileFormProps) {
    const active = useRef(true)
    useEffect(() => {
        active.current = true
        return () => { active.current = false }
    }, [])
    const [isPending, setIsPending] = useState(false)
    const [isUploading, setIsUploading] = useState(false)
    const operation = useRef<'save' | 'upload' | null>(null)
    const router = useRouter()

    const {
        register,
        handleSubmit,
        setValue,
        control,
        formState: { errors },
    } = useForm<ProfileFormValues>({
        resolver: zodResolver(ProfileSchema),
        defaultValues: {
            fullName: initialData.fullName || '',
            bio: initialData.bio || '',
            avatarUrl: initialData.avatarUrl || '',
            location: initialData.location || '',
        },
    })

    const avatarUrl = useWatch({ control, name: 'avatarUrl' })
    const [failedAvatar, setFailedAvatar] = useState<string | null>(null)

    async function onImageUpload(event: React.ChangeEvent<HTMLInputElement>) {
        const file = event.target.files?.[0]
        if (!file || operation.current) return
        if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) || file.size > 5 * 1024 * 1024) { toast.error('Choose a JPG, PNG, WebP, or AVIF image under 5 MB.'); event.target.value = ''; return }

        operation.current = 'upload'
        setIsUploading(true)
        try {
            const supabase = createClient()
            const { data: { user }, error: authError } = await supabase.auth.getUser()
            if (authError || !user || (actorId !== undefined && user.id !== actorId)) throw new Error('Sign in to this account to upload an image.')
            if (!active.current) return
            const extension = {
                'image/jpeg': 'jpg',
                'image/png': 'png',
                'image/webp': 'webp',
                'image/avif': 'avif',
            }[file.type]
            const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`

            const { error: uploadError } = await supabase.storage
                .from('avatars')
                .upload(filePath, file, { contentType: file.type, upsert: false })

            if (uploadError) {
                throw uploadError
            }
            if (!active.current) {
                await supabase.storage.from('avatars').remove([filePath])
                return
            }

            const { data: { publicUrl } } = supabase.storage
                .from('avatars')
                .getPublicUrl(filePath)

            setValue('avatarUrl', publicUrl)
            toast.success('Image uploaded successfully')
        } catch (error) {
            if (!active.current) return
            console.error(error)
            toast.error('Failed to upload image')
        } finally {
            operation.current = null
            if (active.current) setIsUploading(false)
            event.target.value = ''
        }
    }

    async function onSubmit(data: ProfileFormValues) {
        if (operation.current) return
        operation.current = 'save'
        setIsPending(true)
        try {
            const result = await updateProfile(data, actorId)
            if (!active.current) return
            if (result?.error) {
                toast.error(result.error)
            } else {
                toast.success('Profile updated successfully')
                router.refresh()
            }
        } catch {
            if (active.current) toast.error('Something went wrong')
        } finally {
            operation.current = null
            if (active.current) setIsPending(false)
        }
    }

    return (
        <form onSubmit={event => {
            if (operation.current) { event.preventDefault(); return }
            void handleSubmit(onSubmit)(event)
        }} className="space-y-6 max-w-xl">
            {/* Avatar Preview & Upload */}
            <div className="flex items-center gap-6">
                <div className="relative h-20 w-20 overflow-hidden rounded-full border border-neutral-200 bg-neutral-100 dark:border-neutral-800 dark:bg-neutral-800">
                    {avatarUrl && avatarUrl !== failedAvatar ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                            src={avatarUrl}
                            alt="Avatar preview"
                            className="h-full w-full object-cover"
                            onError={() => setFailedAvatar(avatarUrl)}
                        />
                    ) : avatarUrl ? (
                        <p role="status" className="px-2 text-center text-[10px] text-neutral-500 dark:text-neutral-400">Avatar unavailable</p>
                    ) : (
                        <div className="flex h-full w-full items-center justify-center text-neutral-400">
                            <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></svg>
                        </div>
                    )}
                </div>

                <div className="flex flex-col gap-2">
                    <label
                        htmlFor="avatar-upload"
                        className={`inline-flex cursor-pointer items-center justify-center rounded-md border border-neutral-300 bg-white px-4 py-2 text-sm font-medium text-neutral-700 shadow-sm hover:bg-neutral-50 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-emerald-700 dark:border-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:hover:bg-neutral-800 ${isUploading || isPending ? 'opacity-50 pointer-events-none' : ''}`}
                    >
                        {isUploading ? 'Uploading...' : 'Change Avatar'}
                        <input
                            id="avatar-upload"
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/avif"
                            className="sr-only"
                            onChange={onImageUpload}
                            disabled={isUploading || isPending}
                        />
                    </label>
                    <p className="text-xs text-neutral-500">JPG, PNG, WebP, or AVIF. Max 5 MB.</p>
                </div>
            </div>

            <div className="space-y-2">
                <label htmlFor="username" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Username
                </label>
                <input
                    id="username"
                    value={initialData.username}
                    readOnly
                    className="flex h-10 w-full rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-500 cursor-not-allowed focus:outline-none dark:border-gray-800 dark:bg-gray-900/50 dark:text-gray-400"
                />
                <p className="text-[10px] text-neutral-500">Usernames cannot be changed.</p>
            </div>

            <div className="space-y-2">
                <label htmlFor="fullName" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Display Name
                </label>
                <input
                    id="fullName"
                    aria-invalid={!!errors.fullName}
                    aria-describedby={errors.fullName ? "fullName-error" : undefined}
                    disabled={isPending}
                    {...register('fullName')}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-50"
                    placeholder="Your Name"
                />
                {errors.fullName && (
                    <p id="fullName-error" role="alert" className="text-sm text-red-500">{errors.fullName.message}</p>
                )}
            </div>

            <div className="space-y-2">
                <label htmlFor="location" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Location
                </label>
                <input
                    id="location"
                    aria-invalid={!!errors.location}
                    aria-describedby={errors.location ? "location-error" : undefined}
                    disabled={isPending}
                    {...register('location')}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-50"
                    placeholder="e.g. Toronto, ON"
                />
                {errors.location && (
                    <p id="location-error" role="alert" className="text-sm text-red-500">{errors.location.message}</p>
                )}
            </div>

            <div className="space-y-2">
                <label htmlFor="bio" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Bio
                </label>
                <textarea
                    id="bio"
                    aria-invalid={!!errors.bio}
                    aria-describedby={errors.bio ? "bio-error" : undefined}
                    disabled={isPending}
                    {...register('bio')}
                    className="flex min-h-[80px] w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-50"
                    placeholder="Tell us about yourself..."
                />
                {errors.bio && (
                    <p id="bio-error" role="alert" className="text-sm text-red-500">{errors.bio.message}</p>
                )}
            </div>

            {/* Hidden Input for Form Submission compliance if needed, or just let useForm handle it via setValue */}
            <input type="hidden" {...register('avatarUrl')} />

            <div className="flex justify-start border-t border-neutral-200 pt-6 dark:border-neutral-800">
                <button
                    type="submit"
                    disabled={isPending || isUploading}
                    className="inline-flex items-center justify-center rounded-md bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-emerald-600 dark:hover:bg-emerald-700"
                >
                    {isPending ? 'Saving...' : 'Save Profile'}
                </button>
            </div>
        </form>
    )
}
