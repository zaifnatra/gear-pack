'use server'

import { createClient } from '@/lib/supabase/server'
import { getActionUserId } from '@/lib/action-auth'
import { unstable_rethrow } from 'next/navigation'
import { updateProfile as updateProfileService } from '@/lib/services/users'
import { z } from 'zod'
import { revalidatePath } from 'next/cache'

const ProfileSchema = z.object({
    fullName: z.string().min(2, "Name must be at least 2 characters").max(50).optional().or(z.literal("")),
    bio: z.string().max(300, "Bio must be less than 300 characters").optional().or(z.literal("")),
    avatarUrl: z.string().url("Must be a valid URL").optional().or(z.literal("")),
    location: z.string().max(100, "Location must be less than 100 characters").optional().or(z.literal("")),
})

export type ProfileFormValues = z.infer<typeof ProfileSchema>

export async function updateProfile(data: ProfileFormValues, expectedActorId?: string) {
    let actorId: string | null
    try {
        actorId = await getActionUserId(expectedActorId)
    } catch (error) {
        unstable_rethrow(error)
        return { error: 'Authentication is temporarily unavailable. Please try again.' }
    }
    if (!actorId) return { error: 'Unauthorized' }

    const result = ProfileSchema.safeParse(data)

    if (!result.success) {
        return { error: 'Invalid data', details: result.error.flatten() }
    }

    const updateResult = await updateProfileService(actorId, result.data)

    if (!updateResult.success) {
        return { error: updateResult.error ?? 'Failed to update profile' }
    }

    revalidatePath('/dashboard/profile')
    return { success: true }
}

export async function updatePassword(password: string, expectedActorId?: string) {
    try {
        if (!z.string().min(8).max(128).safeParse(password).success) return { error: 'Use a password between 8 and 128 characters.' }
        let actorId: string | null
        try {
            actorId = await getActionUserId(expectedActorId)
        } catch (error) {
            unstable_rethrow(error)
            return { error: 'Authentication is temporarily unavailable. Please try again.' }
        }
        if (!actorId) return { error: 'Unauthorized' }
        const supabase = await createClient({ timeoutMs: 8_000 })
        const { error } = await supabase.auth.updateUser({
            password: password
        })

        if (error) {
            return { error: error.message }
        }

        return { success: true }
    } catch (error) {
        unstable_rethrow(error)
        console.error('Failed to update password:', error)
        return { error: 'Failed to update password' }
    }
}
