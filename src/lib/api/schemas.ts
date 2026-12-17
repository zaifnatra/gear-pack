import {
  Condition,
  Difficulty,
  TripType,
  TripVisibility,
} from "@prisma/client";
import { z } from "zod";
import { isCalendarDateOrTimestamp, normalizeCalendarTimestamp } from "@/lib/calendar-date";

const HttpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => ["http:", "https:"].includes(new URL(value).protocol),
    "Use an HTTP or HTTPS URL.",
  );

export const GearSchema = z.object({
  name: z.string().trim().min(1, "Enter an item name.").max(100),
  brand: z.string().max(100).optional(),
  weightGrams: z
    .number()
    .int()
    .min(0, "Weight cannot be negative")
    .max(2147483647)
    .optional(),
  categoryId: z.string().min(1),
  condition: z.enum(Condition).optional(),
  imageUrl: HttpUrlSchema.optional(),
});

export const TripSchema = z
  .object({
    createKey: z.string().uuid().optional(),
    name: z.string().trim().min(1, "Enter a trip name.").max(120),
    location: z.string().max(200).optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
    startDate: z
      .string()
      .refine(isCalendarDateOrTimestamp, "Enter a valid start date.")
      .transform(normalizeCalendarTimestamp),
    endDate: z
      .string()
      .refine(isCalendarDateOrTimestamp, "Enter a valid end date.")
      .transform(normalizeCalendarTimestamp)
      .optional(),
    type: z.enum(TripType),
    difficulty: z.enum(Difficulty),
    distance: z.number().min(0).optional(),
    elevationGain: z.number().int().min(0).max(2147483647).optional(),
    description: z.string().max(2000).optional(),
    externalUrl: HttpUrlSchema.optional(),
    visibility: z.enum(TripVisibility).optional(),
  })
  .refine(
    (data) =>
      !data.endDate || Date.parse(data.endDate) >= Date.parse(data.startDate),
    {
      message: "End date must be on or after the start date.",
      path: ["endDate"],
    },
  );
