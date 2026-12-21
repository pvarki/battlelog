import { z } from "@hono/zod-openapi";
import type { EventRow } from "../../db/schema.ts";
import { admiraltyCredibilityEnum, admiraltyReliabilityEnum } from "../../db/schema.ts";
import type { EventsFilter } from "../../services/events/events.filter.ts";
import type { CreateEventInput, UpdateEventPatch } from "../../services/events/events.service.ts";

const latLng = z
  .object({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  })
  .openapi("LatLng");

const eventFieldsSchema = z.object({
  header: z.string().min(1),
  eventTime: z.string().datetime().nullish(),
  tags: z.array(z.string()).nullish(),
  hcoeDomains: z.array(z.string()).nullish(),
  admiraltyReliability: z.enum(admiraltyReliabilityEnum.enumValues).nullish(),
  admiraltyAccuracy: z.enum(admiraltyCredibilityEnum.enumValues).nullish(),
  location: z.string().nullish(),
  locationPoint: latLng.nullish(),
  inputSource: z.string().nullish(),
  sourceUri: z.string().nullish(),
  type: z.string().nullish(),
  data: z.unknown().nullish(),
});

export const createEventRequestSchema = eventFieldsSchema
  .extend({
    /** Number the entry in the command post's diary; the number is kept by every later version. */
    diary: z.boolean().optional(),
    /** Reusing this key as the same author returns the first event created with it. */
    idempotencyKey: z.string().uuid().optional(),
  })
  .openapi("CreateEventRequest");
export type CreateEventRequest = z.infer<typeof createEventRequestSchema>;

export const updateEventRequestSchema = eventFieldsSchema
  .partial()
  .extend({
    /** Row id of the version this edit started from; 409 if another version superseded it. */
    baseId: z.string().uuid().optional(),
  })
  .openapi("UpdateEventRequest");
export type UpdateEventRequest = z.infer<typeof updateEventRequestSchema>;

export const eventResponseSchema = z
  .object({
    id: z.string().uuid(),
    eventId: z.string().uuid(),
    /** Commit order for list and stream rows. Encoded as text to preserve bigint precision. */
    streamPosition: z.string().regex(/^\d+$/).optional(),
    createdBy: z.string(),
    updatedBy: z.string().nullable(),
    createdAt: z.string().datetime(),
    header: z.string(),
    eventTime: z.string().datetime().nullable(),
    tags: z.array(z.string()).nullable(),
    hcoeDomains: z.array(z.string()).nullable(),
    admiraltyReliability: z.enum(admiraltyReliabilityEnum.enumValues).nullable(),
    admiraltyAccuracy: z.enum(admiraltyCredibilityEnum.enumValues).nullable(),
    location: z.string().nullable(),
    locationPoint: latLng.nullable(),
    inputSource: z.string().nullable(),
    sourceUri: z.string().nullable(),
    type: z.string().nullable(),
    // z.any (not z.unknown): unknown fails Hono's JSONValue constraint and
    // collapses typed responses to never.
    data: z.any().nullable(),
    diaryNumber: z.number().int().nullable(),
  })
  .openapi("Event");
export type EventResponse = z.infer<typeof eventResponseSchema>;

export const errorResponseSchema = z
  .object({
    error: z.string(),
    code: z.string().optional(),
    resourceId: z.string().uuid().optional(),
  })
  .openapi("ErrorResponse");

/** Comma-separated list query param, validated per-item after splitting. */
const csvParam = <T extends z.ZodTypeAny>(item: T) =>
  z
    .string()
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1))
    .optional();

export const eventsQuerySchema = z.object({
  eventId: z.string().uuid().optional(),
  search: z.string().min(1).optional(),
  tags: csvParam(z.string()),
  hcoeDomains: csvParam(z.string()),
  types: csvParam(z.string()),
  reliabilities: csvParam(z.enum(admiraltyReliabilityEnum.enumValues)),
  credibilities: csvParam(z.enum(admiraltyCredibilityEnum.enumValues)),
  createdBy: z.string().optional(),
  /** JSON object of dot path → exact value, e.g. {"status":"inside"}. Requires `types`. */
  data: z
    .string()
    .transform((v, ctx) => {
      try {
        return JSON.parse(v) as unknown;
      } catch {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "data must be a JSON object" });
        return z.NEVER;
      }
    })
    .pipe(z.record(z.string().min(1), z.string()))
    .optional(),
  /** Only events with a map position. */
  located: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true" || undefined),
  /** Events linked to this TAK item (`data.tak.uid`). */
  takUid: z.string().min(1).optional(),
  /** Happened at or after: the event time, or when logged for events without one. */
  occurredFrom: z.coerce.date().optional(),
  eventTimeFrom: z.coerce.date().optional(),
  eventTimeTo: z.coerce.date().optional(),
  createdAtFrom: z.coerce.date().optional(),
  createdAtTo: z.coerce.date().optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  radiusMeters: z.coerce.number().positive().optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
  /** Keyset pagination: pass the previous page's last id to get older rows. Ignores offset. */
  cursor: z.string().uuid().optional(),
  /** `logged` (default): newest logged first. `happened`: newest event time first, logged time for events without one. */
  sort: z.enum(["logged", "happened"]).default("logged"),
  includeHistory: z
    .enum(["true", "false"])
    .optional()
    .transform((v) => v === "true"),
});
export type EventsQuery = z.infer<typeof eventsQuerySchema>;

/** `data` is unindexed: only allowed when `types` narrows the scan to indexed rows. */
export const dataFilterWithoutTypes = (q: EventsQuery): boolean => !!q.data && !q.types?.length;

export const DATA_NEEDS_TYPES = "data filter requires types";

/** Geo params only take effect when all three of lng/lat/radiusMeters are present. */
export const queryToFilter = ({ lng, lat, radiusMeters, ...rest }: EventsQuery): EventsFilter => ({
  ...rest,
  location:
    lng !== undefined && lat !== undefined && radiusMeters !== undefined
      ? { lng, lat, radiusMeters }
      : undefined,
});

export const toCreateInput = (api: CreateEventRequest, createdBy: string): CreateEventInput => ({
  createdBy,
  updatedBy: null,
  header: api.header,
  eventTime: api.eventTime ? new Date(api.eventTime) : null,
  tags: api.tags ?? null,
  hcoeDomains: api.hcoeDomains ?? null,
  admiraltyReliability: api.admiraltyReliability ?? null,
  admiraltyAccuracy: api.admiraltyAccuracy ?? null,
  location: api.location ?? null,
  locationPoint: api.locationPoint ? [api.locationPoint.lng, api.locationPoint.lat] : null,
  inputSource: api.inputSource ?? null,
  sourceUri: api.sourceUri ?? null,
  type: api.type ?? null,
  data: api.data ?? null,
  diary: api.diary,
  idempotencyKey: api.idempotencyKey,
});

/** Fields copied into the patch as-is (absent = keep, null = clear). */
export const PASSTHROUGH_NULLABLE = [
  "tags",
  "hcoeDomains",
  "admiraltyReliability",
  "admiraltyAccuracy",
  "location",
  "inputSource",
  "sourceUri",
  "type",
  "data",
] as const;

export const toUpdatePatch = (api: UpdateEventRequest): UpdateEventPatch => {
  const patch: UpdateEventPatch = {};
  if (api.header !== undefined) patch.header = api.header;
  if (api.eventTime !== undefined) patch.eventTime = api.eventTime ? new Date(api.eventTime) : null;
  if (api.locationPoint !== undefined) {
    patch.locationPoint = api.locationPoint ? [api.locationPoint.lng, api.locationPoint.lat] : null;
  }
  for (const key of PASSTHROUGH_NULLABLE) {
    // cast: TS can't correlate api[key] with patch[key] across the key union
    if (api[key] !== undefined) patch[key] = (api[key] ?? null) as never;
  }
  return patch;
};

export const toApiEvent = (row: EventRow & { streamPosition?: bigint | null }): EventResponse => ({
  id: row.id,
  eventId: row.eventId,
  streamPosition: row.streamPosition?.toString(),
  createdBy: row.createdBy,
  updatedBy: row.updatedBy,
  createdAt: row.createdAt.toISOString(),
  header: row.header,
  eventTime: row.eventTime?.toISOString() ?? null,
  tags: row.tags,
  hcoeDomains: row.hcoeDomains,
  admiraltyReliability: row.admiraltyReliability,
  admiraltyAccuracy: row.admiraltyAccuracy,
  location: row.location,
  locationPoint: row.locationPoint
    ? { lng: row.locationPoint[0], lat: row.locationPoint[1] }
    : null,
  inputSource: row.inputSource,
  sourceUri: row.sourceUri,
  type: row.type,
  data: row.data,
  diaryNumber: row.diaryNumber,
});
