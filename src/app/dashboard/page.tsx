import { DashboardView } from '@/components/dashboard/DashboardView'
import { redirect } from 'next/navigation'
import { createClient } from '@/lib/supabase/server'
import { getFriendTrips } from '@/app/actions/trips'
import { prisma } from '@/lib/prisma'

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const now = new Date()
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const tripWhere = { participants: { some: { userId: user.id, status: 'ACCEPTED' as const } } }
  const upcomingWhere = { ...tripWhere, OR: [{ endDate: { gte: today } }, { endDate: null, startDate: { gte: today } }] }
  const [profile, gear, upcomingCount, upcomingTrips, friendsResult, inviteCount] = await Promise.all([
    prisma.user.findUnique({ where: { id: user.id }, select: { fullName: true, username: true } }),
    prisma.gearItem.aggregate({ where: { userId: user.id }, _count: { id: true, weightGrams: true }, _sum: { weightGrams: true } }),
    prisma.trip.count({ where: upcomingWhere }),
    prisma.trip.findMany({ where: upcomingWhere, include: { _count: { select: { gearList: true, participants: { where: { status: 'ACCEPTED' } } } } }, orderBy: { startDate: 'asc' }, take: 3 }),
    getFriendTrips(user.id),
    prisma.participant.count({ where: { userId: user.id, status: 'INVITED' } }),
  ])
  return <DashboardView name={profile?.fullName?.split(' ')[0] || profile?.username || 'explorer'} gearCount={gear._count.id} totalWeight={gear._sum.weightGrams ?? 0} unknownWeights={gear._count.id - gear._count.weightGrams} upcomingCount={upcomingCount} upcomingTrips={upcomingTrips} inviteCount={inviteCount} friendsResult={friendsResult} />
}
