/**
 * The Renshuu half of the daily options: fetch today's stats (best-effort), record the day's
 * snapshot, and hand back the recent snapshot history for the trend signals.
 */

import type { RenshuuDailyStats, StudyDailySnapshot, StudySignal } from "@sentence-bank/types";

import { buildRenshuuDailyStats, loadScheduleDue } from "@sentence-bank/types";
import { desc, gte, sql } from "drizzle-orm";

import { db } from "@/db";
import { studyDailySnapshots } from "@/db/schema";
import { fetchRenshuuStudyStats } from "@/services/renshuu/stats";
import { getRenshuuApiKey, getRenshuuStudySettings } from "@/services/settings";

/** How many days of snapshots the signals look back over. */
const SNAPSHOT_LOOKBACK_DAYS = 14;

export interface RenshuuDay {
  stats: RenshuuDailyStats | null;
  snapshots: StudyDailySnapshot[];
  /** Notes for when Renshuu couldn't be read (no key, or it didn't answer). */
  signals: StudySignal[];
}

/** The YYYY-MM-DD `n` days before `day`. */
function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

/**
 * Upsert the day's snapshot. Due counts keep the first reading of the day (the morning load); vocab
 * counts and XP take the latest, and a reading without Renshuu numbers never blanks earlier ones.
 */
export async function recordStudySnapshot(row: StudyDailySnapshot): Promise<void> {
  const whole = (n: number | null) => (n === null ? null : Math.round(n));
  await db
    .insert(studyDailySnapshots)
    .values({
      ...row,
      loadDue: whole(row.loadDue),
      renshuuDue: whole(row.renshuuDue),
      todayVocab: whole(row.todayVocab),
      totalVocab: whole(row.totalVocab),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: studyDailySnapshots.day,
      set: {
        loadDue: sql`coalesce(${studyDailySnapshots.loadDue}, excluded.load_due)`,
        renshuuDue: sql`coalesce(${studyDailySnapshots.renshuuDue}, excluded.renshuu_due)`,
        todayVocab: sql`coalesce(excluded.today_vocab, ${studyDailySnapshots.todayVocab})`,
        totalVocab: sql`coalesce(excluded.total_vocab, ${studyDailySnapshots.totalVocab})`,
        xp: sql`excluded.xp`,
        updatedAt: sql`excluded.updated_at`,
      },
    });
}

export async function listStudySnapshots(since: string): Promise<StudyDailySnapshot[]> {
  const rows = await db
    .select()
    .from(studyDailySnapshots)
    .where(gte(studyDailySnapshots.day, since))
    .orderBy(desc(studyDailySnapshots.day));
  return rows.map(({ updatedAt: _updatedAt, ...row }) => row);
}

/**
 * Read Renshuu for `day` and, when `record`, save the snapshot (XP always, Renshuu numbers when they
 * came back). Renshuu failing never fails the caller: `stats` is null and a signal says why.
 */
export async function loadRenshuuDay(
  day: string,
  todayXp: number,
  record = true,
): Promise<RenshuuDay> {
  const signals: StudySignal[] = [];
  let stats: RenshuuDailyStats | null = null;
  let loadDue: number | null = null;

  const [apiKey, settings] = await Promise.all([getRenshuuApiKey(), getRenshuuStudySettings()]);
  if (!apiKey) {
    signals.push({
      code: "renshuu-not-configured",
      severity: "info",
      message: "No Renshuu API key is set in TripTap Settings, so there are no Renshuu numbers.",
    });
  } else {
    try {
      const { profile, schedules } = await fetchRenshuuStudyStats(apiKey);
      stats = buildRenshuuDailyStats(profile, schedules, settings);
      loadDue = loadScheduleDue(schedules, settings);
    } catch (err) {
      signals.push({
        code: "renshuu-unavailable",
        severity: "warn",
        message: `Renshuu didn't answer, so its numbers are missing (${err instanceof Error ? err.message : String(err)}).`,
      });
    }
  }

  // The history only feeds signals, so a database hiccup here mustn't sink the whole day.
  let snapshots: StudyDailySnapshot[] = [];
  try {
    if (record)
      await recordStudySnapshot({
        day,
        loadDue,
        renshuuDue: stats?.dueToday ?? null,
        todayVocab: stats?.todayVocab ?? null,
        totalVocab: stats?.totalVocab ?? null,
        xp: todayXp,
      });
    snapshots = await listStudySnapshots(daysBefore(day, SNAPSHOT_LOOKBACK_DAYS));
  } catch (err) {
    signals.push({
      code: "snapshot-failed",
      severity: "info",
      message: `Today's study snapshot couldn't be saved, so trend signals are skipped (${err instanceof Error ? err.message : String(err)}).`,
    });
  }
  return {
    stats,
    snapshots,
    signals,
  };
}
