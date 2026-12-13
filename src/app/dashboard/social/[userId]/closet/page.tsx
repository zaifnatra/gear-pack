import { createClient } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import { getPublicProfile, areFriends } from '@/lib/services/social'
import { getGearItems } from '@/app/actions/gear'
import { GearGrid } from '@/components/gear/GearGrid'
import { FriendConnection } from '@/components/social/FriendConnection'
import { SocialAvatar } from '@/components/social/SocialAvatar'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'

export default async function FriendClosetPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')
  const result = await getPublicProfile(user.id, userId)
  if (!result.success || !result.data) notFound()
  const profile = result.data
  const name = profile.fullName || profile.username
  const canView = await areFriends(user.id, userId)
  if (!canView) return <div className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center px-4 text-center"><SocialAvatar src={profile.avatarUrl} name={name} className="mb-5 h-20 w-20" /><h1 className="font-heading text-3xl font-semibold">{name}</h1><p className="mt-2 text-sm text-neutral-500">@{profile.username}</p>{profile.bio && <p className="mt-5 text-sm leading-6 text-neutral-600 dark:text-neutral-300">{profile.bio}</p>}<div className="surface my-7 w-full p-6"><p className="mb-5 text-sm leading-6 text-neutral-500">Connect with {name} to view their gear closet.</p><FriendConnection currentUserId={user.id} targetUserId={userId} requestId={profile.friendshipId} status={profile.friendshipStatus} /></div><Link href="/dashboard/social" className="secondary-button"><ArrowLeft size={16} />Back to friends</Link></div>
  const gear = await getGearItems(userId)
  if (!gear.success) throw new Error('Could not load this gear closet')
  return <div className="space-y-6"><div className="flex items-center gap-4 border-b border-neutral-200 pb-6 dark:border-neutral-800"><Link href="/dashboard/social" aria-label="Back to friends" className="secondary-button p-3"><ArrowLeft size={18} /></Link><SocialAvatar src={profile.avatarUrl} name={name} className="h-12 w-12" /><div><h1 className="font-heading text-2xl font-semibold">{name}’s Closet</h1><p className="mt-1 text-sm text-neutral-500">@{profile.username}</p></div></div><GearGrid items={gear.data || []} showWeight readOnly /></div>
}
