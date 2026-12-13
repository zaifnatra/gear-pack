import { PageBanner } from '@/components/layout/PageBanner'
import Link from 'next/link'
import { ArrowRight, Backpack, CalendarDays, MapPin, Mountain, Users, Weight } from 'lucide-react'
import { formatWeight } from '@/lib/gear'

type UpcomingTrip = {
  id: string
  name: string
  location: string | null
  startDate: Date
  _count: { gearList: number; participants: number }
}
type FriendTrip = {
  id: string
  name: string
  location: string | null
  startDate: Date
  organizer: { fullName: string | null; username: string }
}
type DashboardViewProps = {
  name: string
  gearCount: number
  totalWeight: number
  unknownWeights?: number
  upcomingCount: number
  upcomingTrips: UpcomingTrip[]
  inviteCount: number
  friendsResult: { success: boolean; data?: FriendTrip[] | null }
  preview?: boolean
}

export function DashboardView({
  name,
  gearCount,
  totalWeight,
  unknownWeights = 0,
  upcomingCount,
  upcomingTrips,
  inviteCount,
  friendsResult,
  preview = false,
}: DashboardViewProps) {
  const destination = (href: string) =>
    !preview
      ? href
      : href.startsWith('/dashboard/trips')
        ? '#upcoming-trips'
        : href === '/dashboard/gear'
          ? '#gear-preview'
          : '#friends-activity'
  const dateLabel = (date: Date) =>
    date.toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    })
  const steps = [
    {
      title: 'Manage your gear',
      text: 'Start with your pack, shelter, and sleep system.',
      href: '/dashboard/gear',
      icon: Backpack,
    },
    {
      title: 'Plan a trip',
      text: 'Set dates, choose a location, and build a packing list.',
      href: '/dashboard/trips',
      icon: CalendarDays,
    },
    {
      title: 'Find hiking friends',
      text: 'Connect with friends and coordinate trips.',
      href: '/dashboard/social',
      icon: Users,
    },
  ]

  return (
    <div className="space-y-8">
      <PageBanner
        title={`Welcome back, ${name}.`}
        description="Your gear, your plans, and your next adventure — all in one place."
        image="/header1.jpg"
      >
        <div className="flex flex-wrap gap-3">
          <Link
            href={destination('/dashboard/trips')}
            className="rounded-full bg-white px-6 py-3 text-sm font-semibold text-neutral-900 hover:bg-neutral-100"
          >
            Plan a Trip
          </Link>
          <Link
            href={destination('/dashboard/gear')}
            className="rounded-full border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur-md hover:bg-white/20"
          >
            Manage Gear
          </Link>
        </div>
      </PageBanner>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          {
            label: 'Upcoming trips',
            value: upcomingCount,
            href: '/dashboard/trips',
            icon: Mountain,
          },
          {
            label: 'Gear in your closet',
            value: gearCount,
            href: '/dashboard/gear',
            icon: Backpack,
          },
          {
            label: 'Inventory weight',
            value: formatWeight(totalWeight),
            href: '/dashboard/gear',
            icon: Weight,
          },
          { label: 'Trip invitations', value: inviteCount, href: '/dashboard/trips', icon: Users },
        ].map(({ label, value, href, icon: Icon }) => (
          <Link
            key={label}
            href={destination(href)}
            className="surface p-5 transition-colors hover:border-emerald-300 dark:hover:border-emerald-700"
          >
            <div className="mb-4 flex items-center justify-between text-emerald-700 dark:text-emerald-400">
              <Icon size={20} strokeWidth={1.7} />
              <ArrowRight size={15} />
            </div>
            <p className="font-heading text-3xl font-semibold tracking-tight">{value}</p>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">{label}</p>
          </Link>
        ))}
      </div>
      {unknownWeights > 0 && <p className="text-xs text-neutral-500">Inventory weight includes measured items only. {unknownWeights} item{unknownWeights === 1 ? '' : 's'} still need a weight.</p>}
      {inviteCount > 0 && (
        <Link
          href={destination('/dashboard/trips')}
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
        >
          <span>
            You have {inviteCount} trip invitation{inviteCount === 1 ? '' : 's'} waiting.{' '}
          </span>
          <ArrowRight size={18} className="shrink-0" />
        </Link>
      )}
      <div className="grid gap-8 lg:grid-cols-[1.3fr_1fr]">
        <section id="upcoming-trips">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-heading text-xl font-semibold">Upcoming Trips</h2>
            <Link
              href={destination('/dashboard/trips')}
              className="text-xs font-semibold text-emerald-700 dark:text-emerald-400"
            >
              All trips →
            </Link>
          </div>
          {upcomingTrips.length ? (
            <div className="space-y-3">
              {upcomingTrips.map((trip) => (
                <Link
                  key={trip.id}
                  href={destination(`/dashboard/trips/${trip.id}`)}
                  className="surface flex items-center gap-4 p-5 hover:border-emerald-300"
                >
                  <div className="flex h-14 w-14 shrink-0 flex-col items-center justify-center rounded-xl bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
                    <span className="text-[10px] font-semibold uppercase">
                      {trip.startDate.toLocaleDateString('en-US', {
                        month: 'short',
                        timeZone: 'UTC',
                      })}
                    </span>
                    <span className="font-heading text-2xl font-semibold">
                      {trip.startDate.getUTCDate()}
                    </span>
                  </div>
                  <div className="min-w-0 flex-1">
                    <h3 className="truncate text-sm font-semibold">{trip.name}</h3>
                    <p className="mt-1 flex items-center gap-1 text-xs text-neutral-500">
                      <MapPin size={12} />
                      {trip.location || 'Location to be decided'}
                    </p>
                    <p className="mt-2 text-xs text-neutral-500">
                      {trip._count.gearList} gear items · {trip._count.participants} on the crew
                    </p>
                  </div>
                  <ArrowRight size={17} className="shrink-0 text-neutral-400" />
                </Link>
              ))}
            </div>
          ) : (
            <div className="surface px-6 py-10 text-center">
              <Mountain size={32} strokeWidth={1.3} className="mx-auto mb-4 text-emerald-700" />
              <h3 className="font-heading text-xl font-semibold">No upcoming trips yet.</h3>
              <p className="mt-2 text-sm text-neutral-500">Create a trip to start planning.</p>
              <Link href={destination('/dashboard/trips')} className="secondary-button mt-5">
                Plan your first trip
                <ArrowRight size={15} />
              </Link>
            </div>
          )}
        </section>
        <section>
          <h2 className="mb-4 font-heading text-xl font-semibold">Quick links</h2>
          <div className="surface divide-y divide-neutral-100 dark:divide-neutral-800">
            {steps.map(({ title, text, href, icon: Icon }) => (
              <Link
                key={href}
                href={destination(href)}
                className="flex items-start gap-3 p-5 hover:bg-emerald-50/50 dark:hover:bg-emerald-950/20"
              >
                <Icon
                  size={20}
                  className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400"
                />
                <div className="flex-1">
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="mt-1 text-xs leading-5 text-neutral-500 dark:text-neutral-400">
                    {text}
                  </p>
                </div>
                <ArrowRight size={15} className="mt-1 shrink-0 text-neutral-400" />
              </Link>
            ))}
          </div>
        </section>
      </div>
      <section id="friends-activity">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-heading text-xl font-semibold">Friends’ Activity</h2>
          <Link
            href={destination('/dashboard/social')}
            className="text-xs font-semibold text-emerald-700 dark:text-emerald-400"
          >
            Your friends →
          </Link>
        </div>
        {friendsResult.success && friendsResult.data?.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {friendsResult.data.slice(0, 3).map((trip) => (
              <Link
                key={trip.id}
                href={destination(`/dashboard/trips/${trip.id}`)}
                className="surface p-5 hover:border-emerald-300"
              >
                <p className="text-xs text-neutral-500">
                  {trip.organizer.fullName || trip.organizer.username}’s trip
                </p>
                <h3 className="mt-2 truncate font-heading text-lg font-semibold">{trip.name}</h3>
                <p className="mt-3 text-xs text-neutral-500">
                  {dateLabel(trip.startDate)}
                  {trip.location ? ` · ${trip.location}` : ''}
                </p>
              </Link>
            ))}
          </div>
        ) : (
          <div className="surface flex flex-wrap items-center justify-between gap-4 p-6">
            <p className="text-sm text-neutral-500">
              {friendsResult.success
                ? 'Connect with friends to see their upcoming trips.'
                : 'Friends’ activity couldn’t load. Visit Friends to try again.'}
            </p>
            <Link href={destination('/dashboard/social')} className="secondary-button">
              <Users size={16} />
              Find friends
            </Link>
          </div>
        )}
      </section>
    </div>
  )
}
