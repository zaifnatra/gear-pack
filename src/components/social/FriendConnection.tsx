'use client'

import { useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  sendFriendRequest,
  respondToFriendRequest,
  cancelFriendRequest,
} from '@/app/actions/social'
import { toast } from 'sonner'

type Props = {
  currentUserId: string
  targetUserId: string
  requestId: string | null
  status: 'NONE' | 'FRIENDS' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'BLOCKED'
}

export function FriendConnection({ currentUserId, targetUserId, requestId, status }: Props) {
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const run = (operation: () => Promise<{ success: boolean; error?: string }>) =>
    startTransition(async () => {
      try {
        const result = await operation()
        if (result.success) router.refresh()
        else toast.error(result.error || 'Could not update this connection.')
      } catch {
        toast.error('Could not update this connection. Try again.')
      }
    })
  if (status === 'BLOCKED')
    return <p className="text-sm text-neutral-500">This connection is unavailable.</p>
  if (status === 'FRIENDS') return <p className="text-sm text-emerald-700">You are friends.</p>
  if (status === 'PENDING_RECEIVED' && requestId)
    return (
      <div className="flex justify-center gap-3">
        <button
          disabled={pending}
          className="primary-button"
          onClick={() => run(() => respondToFriendRequest(requestId, 'ACCEPTED'))}
        >
          Accept request
        </button>
        <button
          disabled={pending}
          className="secondary-button"
          onClick={() => run(() => respondToFriendRequest(requestId, 'DECLINED'))}
        >
          Decline
        </button>
      </div>
    )
  if (status === 'PENDING_SENT' && requestId)
    return (
      <div className="space-y-3">
        <p className="text-sm text-neutral-500">Friend request sent.</p>
        <button
          disabled={pending}
          className="secondary-button"
          onClick={() => run(() => cancelFriendRequest(requestId, currentUserId))}
        >
          Cancel request
        </button>
      </div>
    )
  return (
    <button
      disabled={pending}
      className="primary-button"
      onClick={() => run(() => sendFriendRequest(currentUserId, targetUserId))}
    >
      {pending ? 'Sending…' : 'Send friend request'}
    </button>
  )
}
