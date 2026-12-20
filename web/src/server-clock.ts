/**
 * How far this computer's clock may be from BattleOps's server's before an area is refused. Phones refuse
 * a change stamped more than an hour ahead of theirs, and a clock that runs behind hides what phones
 * just wrote.
 */
export const MAX_CLOCK_OFFSET_MS = 5 * 60_000;

/** The server's clock minus this computer's at the latest answer; undefined until one carried a time. */
let serverAhead: number | undefined;

/**
 * Notes the server's time from the `Date` header of an answer BattleOps's own server just gave, which no
 * request of its own is needed for. TAK's answers can't serve: a browser hides their `Date` header, as TAK
 * is on another origin and exposes no headers. An answer without a time changes nothing.
 */
export const noteServerDate = (answer: Pick<Response, "headers">, now = Date.now()) => {
  const header = answer.headers.get("Date");
  const at = header ? Date.parse(header) : Number.NaN;
  if (Number.isFinite(at)) serverAhead = at - now;
};

/**
 * Why nothing may be sent to phones with this computer's clock as it is, or undefined when it may: the
 * clock is off from the server's, or the server hasn't told its time, so nothing says it is right.
 */
export const clockProblem = (): string | undefined => {
  if (serverAhead === undefined) {
    return "BattleOps's server hasn't given its time yet, so this computer's clock can't be checked and phones could ignore the area. Try again in a moment.";
  }
  if (Math.abs(serverAhead) <= MAX_CLOCK_OFFSET_MS) return undefined;
  // The Date header has whole seconds: to the minute is what it can tell.
  const minutes = Math.round(Math.abs(serverAhead) / 60_000);
  return `This computer's clock is ${minutes} min ${serverAhead < 0 ? "ahead of" : "behind"} BattleOps's server, so phones could ignore the area. Set the computer's clock right and try again.`;
};
