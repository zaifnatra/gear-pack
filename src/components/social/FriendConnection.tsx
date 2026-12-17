'use client'

import { useFriendAction } from './use-friend-action'
import {
  sendFriendRequest,
  respondToFriendRequest,
  cancelFriendRequest,
} from '@/app/actions/social'

type Props = {
  currentUserId: string
  targetUserId: string
  requestId: string | null
  status: 'NONE' | 'FRIENDS' | 'PENDING_SENT' | 'PENDING_RECEIVED' | 'BLOCKED'
}

export function FriendConnection(props: Props) {
  return <FriendConnectionSession key={JSON.stringify([props.currentUserId, props.targetUserId, props.requestId, props.status])} {...props} />
}
function FriendConnectionSession({ currentUserId, targetUserId, requestId, status }: Props) {
  const { pending, run } = useFriendAction()
  if (status === 'BLOCKED')
    return <p className="text-sm text-neutral-500">This connection is unavailable.</p>
  if (status === 'FRIENDS') return <p className="text-sm text-emerald-700">You are friends.</p>
  if (status === 'PENDING_RECEIVED' && requestId)
    return (
      <div aria-busy={!!pending} className="flex justify-center gap-3">
        {pending && <p role="status">{pending}</p>}
        <button
          disabled={!!pending}
          className="primary-button"
          onClick={() => run('Accepting request…', () => respondToFriendRequest(requestId, 'ACCEPTED', currentUserId))}
        >
          Accept request
        </button>
        <button
          disabled={!!pending}
          className="secondary-button"
          onClick={() => run('Declining request…', () => respondToFriendRequest(requestId, 'DECLINED', currentUserId))}
        >
          Decline
        </button>
      </div>
    )
  if (status === 'PENDING_SENT' && requestId)
    return (
      <div aria-busy={!!pending} className="space-y-3">
        {pending && <p role="status">{pending}</p>}
        <p className="text-sm text-neutral-500">Friend request sent.</p>
        <button
          disabled={!!pending}
          className="secondary-button"
          onClick={() => run('Cancelling request…', () => cancelFriendRequest(requestId, currentUserId))}
        >
          Cancel request
        </button>
      </div>
    )
  return (
    <div aria-busy={!!pending}>
      {pending && <p role="status">{pending}</p>}
      <button
      disabled={!!pending}
      className="primary-button"
      onClick={() => run('Sending request…', () => sendFriendRequest(currentUserId, targetUserId))}
    >
        {pending ? 'Sending…' : 'Send friend request'}
      </button>
    </div>
  )
}
