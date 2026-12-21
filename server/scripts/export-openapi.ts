import { writeFile } from "node:fs/promises";
import { z } from "zod";
import { createApp } from "../src/app.ts";

const [output, version] = process.argv.slice(2);
if (!output || !version) throw new Error("Usage: pnpm openapi <output> <version>");

// Use the same document the server serves, without starting a listener or running migrations.
const response = await createApp().request("/openapi.json");
if (!response.ok) throw new Error(`OpenAPI request failed (${response.status})`);
const spec = await response.json();
z.object({
  openapi: z.literal("3.1.0"),
  info: z.object({ version: z.literal(version) }),
  paths: z.object({ "/api/v1/events": z.object({}) }),
}).parse(spec);
await writeFile(output, JSON.stringify(spec, null, 2) + "\n");
