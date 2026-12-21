import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { and, desc, inArray, or, type SQL, sql } from "drizzle-orm";
import { events } from "../../db/schema.ts";
import { buildEventsWhere } from "../../services/events/events.filter.ts";
import { eventRows, getStreamCursor } from "../../services/events/events.service.ts";
import { eventResponseSchema, toApiEvent } from "./events.apiSchema.ts";
import { type TableQuery, tableQuerySchema } from "./table-query.apiSchema.ts";

function cell(column: TableQuery["columns"][number], zone: string): SQL {
  switch (column.source) {
    case "header":
      return sql`${events.header}`;
    case "type":
      return sql`${events.type}`;
    case "createdBy":
      return sql`${events.createdBy}`;
    case "tags":
      return sql`array_to_string(${events.tags}, ', ')`;
    case "time":
      return sql`to_char(coalesce(${events.eventTime},${events.createdAt}) AT TIME ZONE ${zone},'DD.MM. HH24:MI')`;
    case "data": {
      const value = sql`(${events.data} #> string_to_array(${column.field}, '.'))`;
      if (column.kind === "images")
        return sql`(SELECT string_agg(item->>'caption', ' ') FROM jsonb_array_elements(CASE WHEN jsonb_typeof(${value})='array' THEN ${value} ELSE '[]'::jsonb END) item WHERE item->>'kind'='battlelog-image')`;
      return sql`(CASE jsonb_typeof(${value}) WHEN 'object' THEN CASE WHEN ${value} ? 'eventId' THEN ${value}->>'label' END WHEN 'array' THEN (SELECT CASE WHEN bool_and(jsonb_typeof(item)='string') THEN string_agg(item #>> '{}', ', ') END FROM jsonb_array_elements(${value}) item) ELSE ${value} #>> '{}' END)`;
    }
  }
}
const contains = (field: SQL, needle: string) => sql`strpos(lower(${field}),lower(${needle}))>0`;
export async function tableRows(query: TableQuery) {
  const conditions = [
    buildEventsWhere({
      ...query,
      search: undefined,
      limit: query.limit,
      offset: 0,
      sort: "logged",
      includeHistory: false,
    }),
  ];
  const cells = query.columns.map((c) => cell(c, query.timeZone));
  if (query.search.trim())
    conditions.push(or(...cells.map((field) => contains(field, query.search.trim()))));
  query.columns.forEach((column, i) => {
    const f = column.filter;
    if (!f) return;
    const field = cells[i]!;
    const kind = column.source === "data" ? column.kind : "text";
    if ((kind === "choice" || kind === "multi") && f.values?.length) {
      const raw = sql`(${events.data} #> string_to_array(${column.field}, '.'))`;
      const picks = sql.join(
        f.values.map((v) => sql`${v}`),
        sql`, `,
      );
      // A list matches when it has any of the picked values.
      conditions.push(
        or(
          sql`(jsonb_typeof(${raw}) = 'array' AND ${raw} ?| ARRAY[${picks}]::text[])`,
          inArray(field, f.values),
        ),
      );
      return;
    }
    if (kind === "boolean" && f.bool) {
      const raw = sql`(${events.data} #> string_to_array(${column.field}, '.'))`;
      conditions.push(
        f.bool === "yes"
          ? sql`${raw} = 'true'::jsonb`
          : sql`(${field} IS NOT NULL OR ${raw} = 'null'::jsonb) AND ${raw} <> 'true'::jsonb`,
      );
      return;
    }
    if (kind !== "count" || (!f.min?.trim() && !f.max?.trim())) {
      if (f.text?.trim()) conditions.push(contains(field, f.text.trim()));
      return;
    }
    for (const [op, bound] of [
      ["min", f.min],
      ["max", f.max],
    ] as const) {
      if (!bound?.trim() || !Number.isFinite(Number(bound))) continue;
      const number = sql`(CASE WHEN ${field} ~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]{1,3})?$' AND length(${field}) < 128 THEN (${field})::numeric END)`;
      conditions.push(
        op === "min" ? sql`${number} >= ${Number(bound)}` : sql`${number} <= ${Number(bound)}`,
      );
    }
  });
  return eventRows()
    .where(and(...conditions))
    .orderBy(desc(events.id))
    .limit(query.limit);
}
const route = createRoute({
  method: "post",
  path: "/event-table/query",
  request: {
    body: { required: true, content: { "application/json": { schema: tableQuerySchema } } },
  },
  responses: {
    200: {
      description: "Matching event heads",
      content: { "application/json": { schema: eventResponseSchema.array() } },
    },
  },
});
export const tableQueryRoutes = new OpenAPIHono().openapi(route, async (c) => {
  c.header("X-Event-Stream-Position", (await getStreamCursor()).position.toString());
  return c.json((await tableRows(c.req.valid("json"))).map(toApiEvent), 200);
});
