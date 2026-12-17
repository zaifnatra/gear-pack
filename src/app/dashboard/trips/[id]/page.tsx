import Link from "next/link";
import Image from "next/image";
import { getTrip } from "@/lib/services/trips";
import { notFound, redirect } from "next/navigation";
import { TripInviteResponse } from "@/components/trips/TripInviteResponse";
import { TripActions } from "@/components/trips/TripActions";
import { getTripGear } from "@/lib/services/tripGear";
import { TripGearList } from "@/components/trips/TripGearList";
import { WeatherWidget } from "@/components/trips/WeatherWidget";
import { getCurrentUser } from "@/lib/server-session";
import { CrewCheck } from "@/components/trips/CrewCheck";
import { canOptimizeImage } from "@/lib/images";
import { TripDetailsHeader } from "./TripDetailsHeader";
import { ReportButton } from "@/components/safety/ReportDialog";
import { isPastTrip } from "@/lib/trips";

export default async function TripDetailsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ gear?: string | string[] }>;
}) {
  const [{ id }, query, user] = await Promise.all([
    params,
    searchParams,
    getCurrentUser(),
  ]);
  if (!user) {
    const next = new URL(
      `/dashboard/trips/${encodeURIComponent(id)}`,
      "https://gearpack.invalid",
    );
    const selectedGear = Array.isArray(query.gear) ? query.gear[0] : query.gear;
    if (selectedGear) next.searchParams.set("gear", selectedGear);
    redirect(`/login?next=${encodeURIComponent(next.pathname + next.search)}`);
  }
  const result = await getTrip(id, user.id);
  if (!result.success && result.code === "UNAVAILABLE")
    throw new Error("Could not load this trip.");
  if (!result || !result.success || !result.trip) notFound();
  const trip = result.trip;
  const isJoined = trip.participants.some(
    (participant) =>
      participant.userId === user.id && participant.status === "ACCEPTED",
  );
  const gearResult = isJoined ? await getTripGear(id, user.id) : null;
  if (isJoined && !gearResult?.success)
    throw new Error("Could not load the trip packing list.");
  const gearList =
    gearResult?.success && gearResult.data ? gearResult.data : [];
  const joined = trip.participants.filter(
    (participant) => participant.status === "ACCEPTED",
  );

  return (
    <div className="space-y-5">
      <Link
        href="/dashboard/trips"
        className="inline-flex text-sm font-medium text-emerald-700 dark:text-emerald-400"
      >
        Trips
      </Link>
      <TripDetailsHeader key={trip.id} trip={trip} currentUserId={user.id} />
      {trip.organizerId !== user.id && (
        <ReportButton
          targetType="TRIP"
          targetId={trip.id}
          targetLabel="this trip"
          label="Report trip"
        />
      )}
      {Array.isArray(trip.plannedKit) &&
        trip.plannedKit.length > 0 &&
        trip.organizerId === user.id && (
          <Link
            href={`/dashboard/trips/import?kit=${encodeURIComponent(trip.id)}`}
            className="inline-block min-h-10 text-sm font-medium text-emerald-700 dark:text-emerald-400"
          >
            Review previous kit
          </Link>
        )}
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0 space-y-5">
          {trip.participants.some(
            (participant) =>
              participant.userId === user.id &&
              participant.status === "INVITED",
          ) && <TripInviteResponse tripId={trip.id} userId={user.id} />}
          {isJoined && (
            <CrewCheck
              tripId={trip.id}
              currentUserId={user.id}
              organizerId={trip.organizerId}
              tripEnded={isPastTrip(trip)}
              members={joined.map((participant) => ({
                id: participant.userId,
                name: participant.user.fullName || participant.user.username,
              }))}
              gear={gearList.map((item) => ({
                id: item.id,
                name: item.gear.name,
                ownerId: item.gear.userId,
                weightGrams: item.gear.weightGrams,
                quantity: item.quantity,
                carriedById: item.carriedById,
                isShared: item.isShared,
                isPacked: item.isPacked,
                ownerApproval: item.ownerApproval,
                carrierAcceptance: item.carrierAcceptance,
                handedOverAt: item.handedOverAt,
                returnRequestedAt: item.returnRequestedAt,
                returnedAt: item.returnedAt,
              }))}
            />
          )}
          {isJoined ? (
            <div id="trip-packing-list" className="scroll-mt-6">
              <TripGearList
                tripId={id}
                currentUserId={user.id}
                gearList={gearList}
                organizerId={trip.organizerId}
                members={joined.map((participant) => ({
                  id: participant.userId,
                  name: participant.user.fullName || participant.user.username,
                }))}
                focusedGearId={
                  typeof query.gear === "string" ? query.gear : undefined
                }
              />
            </div>
          ) : (
            <p className="surface p-6 text-sm text-neutral-500">
              Join this trip to view its packing list.
            </p>
          )}
          <details className="surface p-5">
            <summary className="cursor-pointer font-medium">
              Trip details
            </summary>
            <div className="mt-4 space-y-4 text-sm text-neutral-600 dark:text-neutral-400">
              {isJoined && gearList.length > 0 && (
                <Link
                  href={`/dashboard/trips/import?source=${encodeURIComponent(trip.id)}`}
                  className="inline-block min-h-10 font-medium text-emerald-700 dark:text-emerald-400"
                >
                  Reuse this kit
                </Link>
              )}
              <p>
                {trip.type.replaceAll("_", " ").toLowerCase()} ·{" "}
                {trip.difficulty.toLowerCase()}
                {trip.distance != null ? ` · ${trip.distance} km` : ""}
                {trip.elevationGain != null
                  ? ` · ${trip.elevationGain} m elevation`
                  : ""}
              </p>
              {trip.description && (
                <p className="whitespace-pre-line">{trip.description}</p>
              )}
              {trip.externalUrl && (
                <a
                  href={trip.externalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex font-medium text-emerald-700 dark:text-emerald-400"
                >
                  Open route
                </a>
              )}
              {trip.latitude != null && trip.longitude != null && (
                <WeatherWidget
                  latitude={trip.latitude}
                  longitude={trip.longitude}
                  startDate={new Date(trip.startDate)}
                  endDate={trip.endDate ? new Date(trip.endDate) : undefined}
                />
              )}
            </div>
          </details>
        </div>
        <aside className="space-y-5">
          {isJoined && (
            <TripActions
              tripId={trip.id}
              currentUserId={user.id}
              organizerId={trip.organizerId}
            />
          )}
          <section className="surface p-5" aria-labelledby="trip-crew-heading">
            <h2
              id="trip-crew-heading"
              className="font-heading text-lg font-semibold"
            >
              Crew{" "}
              <span className="text-sm font-normal text-neutral-500">
                · {joined.length} joined
              </span>
            </h2>
            <ul className="mt-4 space-y-4">
              {trip.participants.map((participant) => (
                <li
                  key={participant.userId}
                  className="flex items-center gap-3"
                >
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-neutral-100 text-xs text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
                    {participant.user.avatarUrl ? (
                      <Image
                        src={participant.user.avatarUrl}
                        width={32}
                        height={32}
                        unoptimized={
                          !canOptimizeImage(participant.user.avatarUrl)
                        }
                        alt=""
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      (
                        participant.user.fullName || participant.user.username
                      ).slice(0, 1)
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="break-words text-sm font-medium">
                      {participant.user.fullName || participant.user.username}
                    </p>
                    <p className="text-xs text-neutral-500">
                      {participant.status === "INVITED"
                        ? "Invited"
                        : participant.status === "DECLINED"
                          ? "Declined"
                          : participant.userId === trip.organizerId
                            ? "Organizer"
                            : "Joined"}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
    </div>
  );
}
