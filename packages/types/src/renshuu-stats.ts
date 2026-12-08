/**
 * Renshuu study stats for the LLM-facing daily options, plus the daily snapshot history that turns
 * the old `daily_study_check.py` warnings into server-side signals.
 *
 * Renshuu's read API is `GET /v1/profile` (`studied.today_vocab`, `studied.total_vocab`, …) and
 * `GET /v1/schedule` (`{ schedules: [{ id, name, booktype, is_frozen, today: { review, new }, terms:
 * {...} }] }`). The shapes come from Renshuu's OpenAPI spec as documented by a third-party client, and
 * numbers arrive as strings some of the time, so the readers here are defensive: they coerce numbers
 * and return null for a body they can't read rather than inventing zeroes.
 *
 * Everything here is pure so the API and its tests agree on the rules.
 */

/** The default for {@link RenshuuStudySettings.dailyVocabTarget}: the old script's 100 a day. */
export const DEFAULT_RENSHUU_DAILY_VOCAB_TARGET = 100;

/** Days in a row the load schedule's due count must hold or rise before the load signal fires. */
export const RENSHUU_LOAD_DAYS = 3;

/** How much `total_vocab` must rise since the previous snapshot for the new-word spike signal. */
export const RENSHUU_NEW_WORD_SPIKE = 50;

/** One Renshuu schedule the learner wants reported, with the name it shows under. */
export interface RenshuuTrackedSchedule {
  /** Renshuu's schedule id (the number in `renshuu.org/lesson/c/<id>/…`). */
  id: string;
  /** Display name; empty means "use Renshuu's own name". */
  label: string;
}

/** The study half of the Renshuu settings (the key lives alongside, masked). */
export interface RenshuuStudySettings {
  /** Vocab questions a day to aim for; compared with Renshuu's `today_vocab`. */
  dailyVocabTarget: number;
  /** Schedules to report. Empty means every schedule that isn't frozen. */
  schedules: RenshuuTrackedSchedule[];
  /** The schedule whose due count is watched for the load signal (the "Shallow" deck), or null. */
  loadScheduleId: string | null;
}

export const DEFAULT_RENSHUU_STUDY_SETTINGS: RenshuuStudySettings = {
  dailyVocabTarget: DEFAULT_RENSHUU_DAILY_VOCAB_TARGET,
  schedules: [],
  loadScheduleId: null,
};

/** The bits of `GET /v1/profile` this reads. */
export interface RenshuuProfileStats {
  todayVocab: number;
  todayAll: number;
  /** Lifetime vocab terms studied; null when Renshuu didn't send it (it's not in their spec). */
  totalVocab: number | null;
}

/** One schedule from `GET /v1/schedule`, normalised. */
export interface RenshuuScheduleStats {
  id: string;
  name: string;
  /** vocab, kanji, grammar, sent, conj… (undocumented but always sent); null when missing. */
  bookType: string | null;
  frozen: boolean;
  /** Terms due for review today. */
  dueToday: number;
  /** New terms scheduled for today. */
  newToday: number;
  totalCount: number | null;
  studiedCount: number | null;
}

/** One reported schedule in the daily options. */
export interface RenshuuScheduleReport {
  id: string;
  /** The configured label, or Renshuu's name. */
  name: string;
  dueToday: number;
  newToday: number;
  /** True for the schedule the load signal watches. */
  isLoadSchedule: boolean;
  /** Where to study it on renshuu.org (already a direct link, never a TripTap redirect). */
  url: string;
  /** The same renshuu.org link, so every study item has a `directUrl` to read. */
  directUrl: string;
}

/** The `renshuu` block of `GET /api/study/daily-options`. */
export interface RenshuuDailyStats {
  todayVocab: number;
  dailyVocabTarget: number;
  /** Vocab questions left to reach the target (0 once it's met). */
  vocabRemaining: number;
  totalVocab: number | null;
  /** Due reviews summed over the reported schedules. */
  dueToday: number;
  schedules: RenshuuScheduleReport[];
}

/** One row of the daily snapshot history (`study_daily_snapshots`). */
export interface StudyDailySnapshot {
  /** Learning day (YYYY-MM-DD), honouring the day-start hour. */
  day: string;
  /** The load schedule's due count at the day's first reading; null when unknown. */
  loadDue: number | null;
  /** Due reviews over the reported schedules at the day's first reading. */
  renshuuDue: number | null;
  /** Renshuu `today_vocab` at the day's latest reading. */
  todayVocab: number | null;
  /** Renshuu `total_vocab` at the day's latest reading. */
  totalVocab: number | null;
  /** TripTap XP earned that day, at the latest reading. */
  xp: number;
}

export interface StudySignal {
  code: string;
  severity: "info" | "warn";
  message: string;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Renshuu sometimes double-encodes its JSON as a string; unwrap that once. */
function unwrap(body: unknown): unknown {
  if (typeof body !== "string") return body;
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
}

/** Read `GET /v1/profile`, or null when the body has no `studied` counts. */
export function readRenshuuProfile(body: unknown): RenshuuProfileStats | null {
  const data = unwrap(body);
  if (!isRecord(data) || !isRecord(data.studied)) return null;
  const todayVocab = toNumber(data.studied.today_vocab);
  if (todayVocab === null) return null;
  return {
    todayVocab,
    todayAll: toNumber(data.studied.today_all) ?? todayVocab,
    totalVocab: toNumber(data.studied.total_vocab),
  };
}

function readSchedule(raw: unknown): RenshuuScheduleStats | null {
  if (!isRecord(raw)) return null;
  const id = typeof raw.id === "number" || typeof raw.id === "string" ? String(raw.id).trim() : "";
  if (!id) return null;
  const today = isRecord(raw.today) ? raw.today : {};
  const terms = isRecord(raw.terms) ? raw.terms : {};
  return {
    id,
    name: typeof raw.name === "string" && raw.name.trim() ? raw.name.trim() : `Schedule ${id}`,
    bookType: typeof raw.booktype === "string" && raw.booktype ? raw.booktype : null,
    frozen: toNumber(raw.is_frozen) === 1 || raw.is_frozen === true,
    dueToday: toNumber(today.review) ?? 0,
    newToday: toNumber(today.new) ?? 0,
    totalCount: toNumber(terms.total_count),
    studiedCount: toNumber(terms.studied_count),
  };
}

/** Read `GET /v1/schedule` (`{ schedules: [...] }`, or a bare array), or null when unreadable. */
export function readRenshuuSchedules(body: unknown): RenshuuScheduleStats[] | null {
  const data = unwrap(body);
  const list = Array.isArray(data)
    ? data
    : isRecord(data) && Array.isArray(data.schedules)
      ? data.schedules
      : null;
  if (!list) return null;
  return list.map(readSchedule).filter((s): s is RenshuuScheduleStats => s !== null);
}

/** The renshuu.org page for studying a schedule. */
export function renshuuScheduleUrl(
  schedule: Pick<RenshuuScheduleStats, "id" | "bookType">,
): string {
  const kind =
    schedule.bookType && ["vocab", "kanji", "grammar", "sent"].includes(schedule.bookType)
      ? schedule.bookType
      : "vocab";
  return `https://www.renshuu.org/lesson/c/${encodeURIComponent(schedule.id)}/${kind}/`;
}

/**
 * Combine the profile, the schedules and the settings into the daily-options block. Configured
 * schedules are reported in their configured order (a configured id Renshuu didn't return is left
 * out); with none configured, every schedule that isn't frozen is.
 */
export function buildRenshuuDailyStats(
  profile: RenshuuProfileStats,
  schedules: RenshuuScheduleStats[],
  settings: RenshuuStudySettings,
): RenshuuDailyStats {
  const byId = new Map(schedules.map(s => [s.id, s]));
  const picked: { schedule: RenshuuScheduleStats; label: string }[] =
    settings.schedules.length > 0
      ? settings.schedules.flatMap(t => {
          const schedule = byId.get(t.id);
          return schedule
            ? [
                {
                  schedule,
                  label: t.label.trim(),
                },
              ]
            : [];
        })
      : schedules
          .filter(s => !s.frozen)
          .map(schedule => ({
            schedule,
            label: "",
          }));
  const reports: RenshuuScheduleReport[] = picked.map(({ schedule, label }) => ({
    id: schedule.id,
    name: label || schedule.name,
    dueToday: schedule.dueToday,
    newToday: schedule.newToday,
    isLoadSchedule: schedule.id === settings.loadScheduleId,
    url: renshuuScheduleUrl(schedule),
    directUrl: renshuuScheduleUrl(schedule),
  }));
  return {
    todayVocab: profile.todayVocab,
    dailyVocabTarget: settings.dailyVocabTarget,
    vocabRemaining: Math.max(0, settings.dailyVocabTarget - profile.todayVocab),
    totalVocab: profile.totalVocab,
    dueToday: reports.reduce((sum, r) => sum + r.dueToday, 0),
    schedules: reports,
  };
}

/** The load schedule's due count, from all schedules (it needn't be a reported one). */
export function loadScheduleDue(
  schedules: RenshuuScheduleStats[],
  settings: RenshuuStudySettings,
): number | null {
  if (!settings.loadScheduleId) return null;
  return schedules.find(s => s.id === settings.loadScheduleId)?.dueToday ?? null;
}

/** The YYYY-MM-DD `n` days before `day`. */
function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * Whether the load schedule's due count has held or risen on each of the last
 * {@link RENSHUU_LOAD_DAYS} calendar days (so it needs that many + 1 consecutive daily readings, the
 * last one today's). A missing day breaks the run, unlike the old script, which counted runs.
 */
export function loadIsStuck(snapshots: StudyDailySnapshot[], today: string): boolean {
  const byDay = new Map(snapshots.map(s => [s.day, s.loadDue]));
  const values: number[] = [];
  for (let i = RENSHUU_LOAD_DAYS; i >= 0; i--) {
    const v = byDay.get(daysBefore(today, i));
    if (v === null || v === undefined) return false;
    values.push(v);
  }
  if (values[values.length - 1] <= 0) return false;
  return values.every((v, i) => i === 0 || v >= values[i - 1]);
}

/**
 * How much `total_vocab` rose between the latest earlier snapshot that has one and today's value,
 * or null when there's nothing to compare.
 */
export function newWordsSinceLastSnapshot(
  snapshots: StudyDailySnapshot[],
  today: string,
  totalVocab: number | null,
): { added: number; since: string } | null {
  if (totalVocab === null) return null;
  const previous = snapshots
    .filter(s => s.day < today && s.totalVocab !== null)
    .sort((a, b) => b.day.localeCompare(a.day))[0];
  if (!previous || previous.totalVocab === null) return null;
  return {
    added: totalVocab - previous.totalVocab,
    since: previous.day,
  };
}

/**
 * The old script's checks as signals: the vocab target, the stuck review load and the new-word
 * spike. `snapshots` must already include today's row.
 */
export function renshuuSignals(
  stats: RenshuuDailyStats,
  snapshots: StudyDailySnapshot[],
  today: string,
): StudySignal[] {
  const signals: StudySignal[] = [];
  if (stats.vocabRemaining > 0) {
    signals.push({
      code: "renshuu-vocab-target",
      severity: "info",
      message: `Renshuu: ${stats.todayVocab}/${stats.dailyVocabTarget} vocab questions today; ${stats.vocabRemaining} to go.`,
    });
  }
  if (loadIsStuck(snapshots, today)) {
    const load = stats.schedules.find(s => s.isLoadSchedule);
    signals.push({
      code: "renshuu-load",
      severity: "warn",
      message:
        `Renshuu: due reviews in ${load ? `"${load.name}"` : "the load schedule"} haven't gone down for ` +
        `${RENSHUU_LOAD_DAYS} days in a row. Suggest adding fewer new words until they do.`,
    });
  }
  const spike = newWordsSinceLastSnapshot(snapshots, today, stats.totalVocab);
  if (spike && spike.added >= RENSHUU_NEW_WORD_SPIKE) {
    signals.push({
      code: "renshuu-new-word-spike",
      severity: "warn",
      message:
        `Renshuu: ${spike.added} more vocab terms studied than on ${spike.since}. ` +
        "Suggest reviewing and reinforcing before adding more.",
    });
  }
  return signals;
}

/** Apply a settings update: trim ids and labels, drop blank and repeated ids, keep unset fields. */
export function normalizeRenshuuStudySettings(
  current: RenshuuStudySettings,
  patch: Partial<RenshuuStudySettings>,
): RenshuuStudySettings {
  const schedules = (patch.schedules ?? current.schedules)
    .map(s => ({
      id: String(s.id).trim(),
      label: (s.label ?? "").trim(),
    }))
    .filter((s, i, all) => s.id !== "" && all.findIndex(o => o.id === s.id) === i);
  const loadScheduleId =
    patch.loadScheduleId === undefined
      ? current.loadScheduleId
      : patch.loadScheduleId?.trim() || null;
  return {
    dailyVocabTarget: patch.dailyVocabTarget ?? current.dailyVocabTarget,
    schedules,
    loadScheduleId,
  };
}

/** Parse the stored settings value, falling back to the defaults field by field. */
export function parseRenshuuStudySettings(raw: string | null): RenshuuStudySettings {
  if (!raw)
    return {
      ...DEFAULT_RENSHUU_STUDY_SETTINGS,
    };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return {
      ...DEFAULT_RENSHUU_STUDY_SETTINGS,
    };
  }
  if (!isRecord(data))
    return {
      ...DEFAULT_RENSHUU_STUDY_SETTINGS,
    };
  const target = toNumber(data.dailyVocabTarget);
  const schedules = Array.isArray(data.schedules)
    ? data.schedules.flatMap((s: unknown) =>
        isRecord(s) && (typeof s.id === "string" || typeof s.id === "number")
          ? [
              {
                id: String(s.id),
                label: typeof s.label === "string" ? s.label : "",
              },
            ]
          : [],
      )
    : [];
  return normalizeRenshuuStudySettings(DEFAULT_RENSHUU_STUDY_SETTINGS, {
    dailyVocabTarget:
      target !== null && target >= 0 ? Math.round(target) : DEFAULT_RENSHUU_DAILY_VOCAB_TARGET,
    schedules,
    loadScheduleId: typeof data.loadScheduleId === "string" ? data.loadScheduleId : null,
  });
}
