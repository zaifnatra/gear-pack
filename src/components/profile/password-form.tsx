'use client'

import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { toast } from 'sonner'
import { updatePassword } from '@/app/dashboard/profile/actions'
import { useEffect, useRef, useState } from 'react'

const PasswordSchema = z.object({
    password: z.string().min(8, "Password must be at least 8 characters").max(128),
    confirmPassword: z.string().min(8, "Password must be at least 8 characters").max(128),
}).refine((data) => data.password === data.confirmPassword, {
    message: "Passwords don't match",
    path: ["confirmPassword"],
})

type PasswordFormValues = z.infer<typeof PasswordSchema>

export function PasswordForm({ actorId }: { actorId?: string }) {
    return <PasswordFormSession key={actorId || 'password'} actorId={actorId} />
}

function PasswordFormSession({ actorId }: { actorId?: string }) {
    const mounted = useRef(true)
    useEffect(() => {
        mounted.current = true
        return () => { mounted.current = false }
    }, [])
    const [isPending, setIsPending] = useState(false)
    const busy = useRef(false)

    const {
        register,
        handleSubmit,
        reset,
        formState: { errors },
    } = useForm<PasswordFormValues>({
        resolver: zodResolver(PasswordSchema),
    })

    async function onSubmit(data: PasswordFormValues) {
        if (busy.current) return
        busy.current = true
        setIsPending(true)
        try {
            const result = await updatePassword(data.password, actorId)
            if (!mounted.current) return
            if (result.error) {
                toast.error(result.error)
            } else {
                toast.success('Password updated successfully')
                reset()
            }
        } catch {
            if (mounted.current) toast.error('Something went wrong')
        } finally {
            busy.current = false
            if (mounted.current) setIsPending(false)
        }
    }

    return (
        <form onSubmit={event => {
            if (busy.current) { event.preventDefault(); return }
            void handleSubmit(onSubmit)(event)
        }} className="space-y-6 max-w-xl">
            <h2 className="text-lg font-medium text-neutral-900 dark:text-neutral-100">Change Password</h2>

            <div className="space-y-2">
                <label htmlFor="new-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    New Password
                </label>
                <input
                    id="new-password"
                    aria-invalid={!!errors.password}
                    aria-describedby={errors.password ? "new-password-error" : undefined}
                    disabled={isPending}
                    autoComplete="new-password"
                    type="password"
                    {...register('password')}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-50"
                    placeholder="••••••••"
                />
                {errors.password && (
                    <p id="new-password-error" role="alert" className="text-sm text-red-500">{errors.password.message}</p>
                )}
            </div>

            <div className="space-y-2">
                <label htmlFor="confirm-password" className="block text-sm font-medium text-gray-700 dark:text-gray-300">
                    Confirm Password
                </label>
                <input
                    id="confirm-password"
                    aria-invalid={!!errors.confirmPassword}
                    aria-describedby={errors.confirmPassword ? "confirm-password-error" : undefined}
                    disabled={isPending}
                    autoComplete="new-password"
                    type="password"
                    {...register('confirmPassword')}
                    className="flex h-10 w-full rounded-md border border-gray-300 bg-transparent px-3 py-2 text-sm placeholder:text-gray-400 focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-transparent disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-700 dark:text-gray-50"
                    placeholder="••••••••"
                />
                {errors.confirmPassword && (
                    <p id="confirm-password-error" role="alert" className="text-sm text-red-500">{errors.confirmPassword.message}</p>
                )}
            </div>

            <div className="flex justify-start border-t border-neutral-200 pt-6 dark:border-neutral-800">
                <button
                    type="submit"
                    disabled={isPending}
                    className="inline-flex items-center justify-center rounded-md bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-neutral-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-neutral-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700"
                >
                    {isPending ? 'Updating...' : 'Update Password'}
                </button>
            </div>
        </form>
    )
}
