import { describe, expect, it } from "vitest";
import { isCalendarDay, isCalendarDateOrTimestamp, normalizeCalendarTimestamp } from "../calendar-date";
import { TripSchema } from "../api/schemas";
import { parseTripReviewChoices } from "../trip-plan-draft";
import { createGuestPlan, GuestPlanSchema } from "../guest-plan";
const trip = { name: "Trail day", type: "DAY_HIKE", difficulty: "EASY" };
describe("real calendar dates", () => {
  it.each([
    "2027-02-29",
    "2026-02-30",
    "2027-04-31",
    "2027-13-01",
    "2027-00-01",
    "2027-01-00",
    "1900-02-29",
    "0000-01-01",
  ])("rejects impossible day %s across API and saved drafts", (date) => {
    expect(isCalendarDay(date)).toBe(false);
    expect(TripSchema.safeParse({ ...trip, startDate: date }).success).toBe(
      false,
    );
    expect(
      TripSchema.safeParse({ ...trip, startDate: "2027-01-01", endDate: date })
        .success,
    ).toBe(false);
    expect(
      parseTripReviewChoices(
        JSON.stringify({
          name: "Trip",
          date,
          friends: [],
          selected: [],
          mapping: {},
        }),
      ),
    ).toBeNull();
    const plan = createGuestPlan();
    plan.trips[0].startDate = date;
    expect(GuestPlanSchema.safeParse(plan).success).toBe(false);
  });
  it.each(["2028-02-29", "2000-02-29", "2027-04-30", "2027-12-31"])(
    "accepts valid boundary day %s",
    (date) => {
      expect(isCalendarDay(date)).toBe(true);
      expect(TripSchema.safeParse({ ...trip, startDate: date }).success).toBe(
        true,
      );
      expect(
        parseTripReviewChoices(
          JSON.stringify({
            name: "Trip",
            date,
            friends: [],
            selected: [],
            mapping: {},
          }),
        ),
      ).not.toBeNull();
    },
  );
  it.each([
    "2028-02-29T12:30:00Z",
    "2028-02-29T12:30:00.123Z",
    "2028-02-29T12:30:00-05:00",
    "2028-02-29T12:30:00+0530",
    "2028-02-29T12:30",
    "2028-02-29T12:30:00",
  ])("accepts and normalizes supported ISO timestamp %s", (date) => {
    expect(isCalendarDateOrTimestamp(date)).toBe(true);
    expect(TripSchema.parse({ ...trip, startDate: date }).startDate).toBe(normalizeCalendarTimestamp(date));
    expect(isCalendarDay(date)).toBe(false);
  });
  it.each([
    "2027-02-29T12:30:00Z",
    "2027-04-31T12:00:00-05:00",
    "2028-02-29T25:00:00Z",
    "2028-02-29T24:00:00Z",
    "2028-02-29T12:60:00Z",
    "2028-02-29T12:30:61Z",
    "March 1, 2027",
    "2027-1-1",
    "2027-01-01junk",
  ])("rejects normalized or malformed datetime %s", (date) => {
    expect(isCalendarDateOrTimestamp(date)).toBe(false);
    expect(TripSchema.safeParse({ ...trip, startDate: date }).success).toBe(
      false,
    );
  });
  it("retains blank optional draft dates and compares timestamp instants", () => {
    expect(
      parseTripReviewChoices(
        JSON.stringify({
          name: "Trip",
          date: "",
          friends: [],
          selected: [],
          mapping: {},
        }),
      ),
    ).not.toBeNull();
    expect(
      TripSchema.safeParse({
        ...trip,
        startDate: "2028-02-29T12:00:00Z",
        endDate: "2028-02-29T06:00:00-05:00",
      }).success,
    ).toBe(false);
    expect(
      TripSchema.safeParse({
        ...trip,
        startDate: "2028-02-29T12:00:00Z",
        endDate: "2028-02-29T07:00:00-05:00",
      }).success,
    ).toBe(true);
  });
});

it('normalizes unzoned trip timestamps before comparing date ranges', () => {
  expect(TripSchema.parse({ ...trip, startDate: '2028-02-29T12:30', endDate: '2028-02-29T12:30:01.123' })).toMatchObject({
    startDate: '2028-02-29T12:30Z', endDate: '2028-02-29T12:30:01.123Z',
  })
  expect(TripSchema.parse({ ...trip, startDate: '2028-02-29' }).startDate).toBe('2028-02-29')
  expect(TripSchema.parse({ ...trip, startDate: '2028-02-29T12:30:00.123-0500' }).startDate).toBe('2028-02-29T12:30:00.123-0500')
  expect(TripSchema.safeParse({ ...trip, startDate: '2028-02-29T12:00', endDate: '2028-02-29T06:00-05:00' }).success).toBe(false)
  expect(TripSchema.safeParse({ ...trip, startDate: '2028-02-29T12:00', endDate: '2028-02-29T07:00-05:00' }).success).toBe(true)
})
