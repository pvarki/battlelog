/** Univer's command that rewrites the colored runs of a formula being edited. */
export const REPLACE_TEXT_RUNS_COMMAND = "doc.command.replace-text-runs";

type TextRun = {
  st: number;
  ed: number;
  ts?: { cl?: { rgb?: string | null } | null } & Record<string, unknown>;
} & Record<string, unknown>;

type ReplaceTextRunsParams = {
  body?: { dataStream?: string; textRuns?: TextRun[] };
};

const hasColor = (run: TextRun) => Boolean(run.ts?.cl?.rgb);

/**
 * Univer's formula highlighter colors every token, but leaves the leading `=`
 * (and the whole text, when the formula has no tokens yet) without a color.
 * Uncolored text falls back to the document renderer's black, which is
 * unreadable on the dark table. Give every uncolored character the table's
 * text color, in place, before the command runs.
 */
export const colorUncoloredEditorText = (params: unknown, color: string): void => {
  const body = (params as ReplaceTextRunsParams | undefined)?.body;
  const length = body?.dataStream?.length ?? 0;
  if (!body || length === 0) return;

  const runs = [...(body.textRuns ?? [])].sort((a, b) => a.st - b.st);
  const colored: TextRun[] = [];
  let cursor = 0;
  for (const run of runs) {
    if (run.st > cursor) colored.push({ st: cursor, ed: run.st, ts: { cl: { rgb: color } } });
    colored.push(hasColor(run) ? run : { ...run, ts: { ...run.ts, cl: { rgb: color } } });
    cursor = Math.max(cursor, run.ed);
  }
  if (cursor < length) colored.push({ st: cursor, ed: length, ts: { cl: { rgb: color } } });
  body.textRuns = colored;
};
