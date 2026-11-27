import data from "../tg-data/hints.json";

type Lock = { scrambled: string; answers: string[] };
type Hint = { id: string; slot: string; trees?: number; text: string; textEn?: string; lock?: Lock };
type Challenge = { id: string; slot: string; trees: number; winners?: number; text: string; textEn?: string };

const HINTS_PATH = "/api/tg/hints";
const UNLOCK_PATH = "/api/tg/unlock";
const HOST_PATH = "/api/tg/host";

const treesOf = (h: Hint) => (h.trees === 2 ? 2 : 1);
const winnersOf = (c: Challenge) => c.winners ?? 1;

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const toInstant = (hhmm: string) => new Date(`${data.date}T${hhmm}:00${data.utcOffset}`);
const toMinutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));
const timePoint = (hhmm: string) => ({ time: hhmm, iso: toInstant(hhmm).toISOString() });
const normalizeKey = (s: string) => s.trim().toUpperCase().replace(/\s+/g, "");
const newestFirst = (x: { releasedAt: Date; id: string }, y: { releasedAt: Date; id: string }) =>
  y.releasedAt.getTime() - x.releasedAt.getTime() || y.id.localeCompare(x.id);

const scheduledHints = (data.hints as Hint[]).filter((h) => HHMM.test(h.slot));
const scheduledChallenges = ((data.challenges ?? []) as Challenge[]).filter((c) => HHMM.test(c.slot));
const hintSlots = [...new Set(scheduledHints.map((h) => h.slot))].sort();

// Guest-safe rules only: reward sizes per action are public, inventory totals are not.
const info = (() => {
  const perSlot = hintSlots.map((s) => scheduledHints.filter((h) => h.slot === s).length);
  const uniform = (xs: number[]) => (new Set(xs).size === 1 ? xs[0] : null);
  return {
    totalHints: scheduledHints.length,
    hintsPerRelease: Math.max(0, ...perSlot),
    intervalMinutes: hintSlots.length > 1 ? toMinutes(hintSlots[1]) - toMinutes(hintSlots[0]) : null,
    firstReleaseAt: hintSlots.length ? timePoint(hintSlots[0]) : null,
    lastReleaseAt: hintSlots.length ? timePoint(hintSlots[hintSlots.length - 1]) : null,
    countStartsAt: timePoint(data.countStartsAt),
    bonusTreesPerHint: 2,
    totalChallenges: scheduledChallenges.length,
    treesPerChallenge: uniform(scheduledChallenges.map((c) => c.trees)),
    winnersPerChallenge: uniform(scheduledChallenges.map(winnersOf)),
    games: { count: data.games?.count ?? 0, treesPerWinner: data.games?.treesPerWinner ?? 0 },
  };
})();

const budget = (() => {
  const regular = scheduledHints.filter((h) => treesOf(h) === 1).length;
  const bonus = scheduledHints.length - regular;
  const hintedTrees = regular + bonus * 2;
  const challengeTrees = scheduledChallenges.reduce((n, c) => n + c.trees * winnersOf(c), 0);
  const gameTrees = data.games?.gameTrees ?? 0;
  const reserveTrees = data.reserveTrees ?? 0;
  return {
    totalTrees: data.totalTrees,
    huntTrees: data.huntTrees,
    hintedTrees,
    regularHints: regular,
    bonusHints: bonus,
    randomTrees: data.huntTrees - hintedTrees,
    challengeTrees,
    gameTrees,
    reserveTrees,
    budgetOk:
      data.huntTrees >= hintedTrees &&
      data.totalTrees === data.huntTrees + challengeTrees + gameTrees + reserveTrees,
  };
})();

// Host-only view: fetched only when the page is switched into host mode, never by guest polling.
const hostView = (now: Date) => {
  const slots = [...new Set([...scheduledHints, ...scheduledChallenges].map((x) => x.slot))].sort();
  return json({
    now: now.toISOString(),
    budget,
    schedule: slots.map((slot) => ({
      slot,
      releasedAt: toInstant(slot).toISOString(),
      released: toInstant(slot) <= now,
      hints: scheduledHints
        .filter((h) => h.slot === slot)
        .map((h) => ({
          id: h.id,
          trees: treesOf(h),
          text: h.text,
          textEn: h.textEn,
          ...(h.lock ? { lock: { scrambled: h.lock.scrambled, answers: h.lock.answers } } : {}),
        })),
      challenges: scheduledChallenges
        .filter((c) => c.slot === slot)
        .map((c) => ({ id: c.id, trees: c.trees, winners: winnersOf(c), text: c.text, textEn: c.textEn })),
    })),
  });
};

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const listHints = (now: Date) => {
  const released = scheduledHints
    .map((h) => ({ h, id: h.id, releasedAt: toInstant(h.slot) }))
    // Hints the host left blank are skipped rather than shown as empty cards.
    .filter((x) => x.releasedAt <= now && x.h.text.trim())
    .sort(newestFirst)
    .map(({ h, releasedAt }) => {
      const base = { id: h.id, slot: h.slot, trees: treesOf(h) };
      const tail = { releasedAt: releasedAt.toISOString() };
      if (h.lock) return { ...base, locked: true, scrambled: h.lock.scrambled, ...tail };
      return { ...base, text: h.text, ...(h.textEn ? { textEn: h.textEn } : {}), ...tail };
    });

  const releasedChallenges = scheduledChallenges
    .map((c) => ({ c, id: c.id, releasedAt: toInstant(c.slot) }))
    .filter((x) => x.releasedAt <= now)
    .sort(newestFirst)
    .map(({ c, releasedAt }) => ({
      id: c.id,
      slot: c.slot,
      trees: c.trees,
      winners: winnersOf(c),
      text: c.text,
      ...(c.textEn ? { textEn: c.textEn } : {}),
      releasedAt: releasedAt.toISOString(),
    }));

  const upcoming = [...scheduledHints, ...scheduledChallenges]
    .map((x) => toInstant(x.slot))
    .filter((t) => t > now)
    .sort((x, y) => x.getTime() - y.getTime());

  const phase = released.length === 0 ? "before" : upcoming.length === 0 ? "done" : "live";

  return json({
    now: now.toISOString(),
    released,
    releasedChallenges,
    nextReleaseAt: upcoming[0]?.toISOString() ?? null,
    countStartsAt: info.countStartsAt.iso,
    phase,
    info,
  });
};

const unlock = async (req: Request, now: Date) => {
  let body: { id?: unknown; key?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ ok: false }, 400);
  }
  if (typeof body.id !== "string" || typeof body.key !== "string") return json({ ok: false }, 400);

  const hint = scheduledHints.find((h) => h.id === body.id);
  if (!hint?.lock || toInstant(hint.slot) > now) return json({ ok: false }, 403);

  const key = normalizeKey(body.key);
  if (!key || !hint.lock.answers.some((a) => normalizeKey(a) === key)) return json({ ok: false });

  return json({ ok: true, id: hint.id, text: hint.text, ...(hint.textEn ? { textEn: hint.textEn } : {}) });
};

export default async (req: Request) => {
  const url = new URL(req.url);
  // Preview time travel is open to anyone (accepted risk: it only reveals hints early).
  const at = url.searchParams.get("at");
  const now = at && HHMM.test(at) ? toInstant(at) : new Date();
  if (url.pathname === UNLOCK_PATH && req.method === "POST") return unlock(req, now);
  if (url.pathname === HINTS_PATH && req.method === "GET") return listHints(now);
  if (url.pathname === HOST_PATH && req.method === "GET") return hostView(now);
  return new Response("Method Not Allowed", { status: 405 });
};

// Netlify reads config statically, so paths must be literals.
export const config = { path: ["/api/tg/hints", "/api/tg/unlock", "/api/tg/host"] };
