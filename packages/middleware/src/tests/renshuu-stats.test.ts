import type { RenshuuStudySettings, StudyDailySnapshot } from "@sentence-bank/types";

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  buildRenshuuDailyStats,
  DEFAULT_RENSHUU_STUDY_SETTINGS,
  loadIsStuck,
  loadScheduleDue,
  newWordsSinceLastSnapshot,
  normalizeRenshuuStudySettings,
  parseRenshuuStudySettings,
  readRenshuuProfile,
  readRenshuuSchedules,
  renshuuScheduleUrl,
  renshuuSignals,
} from "@sentence-bank/types";

const scheduleBody = {
  schedules: [
    {
      id: "7236420",
      name: "Shallow recognition",
      booktype: "vocab",
      is_frozen: 0,
      today: {
        review: "42",
        new: 5,
      },
      terms: {
        total_count: 300,
        studied_count: "250",
      },
    },
    {
      id: 1641802,
      name: "Genki",
      booktype: "vocab",
      is_frozen: 0,
      today: {
        review: 7,
        new: 0,
      },
    },
    {
      id: 999,
      name: "Old kanji",
      booktype: "kanji",
      is_frozen: 1,
      today: {
        review: 3,
        new: 0,
      },
    },
    {
      name: "no id",
    },
  ],
};

const settings: RenshuuStudySettings = {
  dailyVocabTarget: 100,
  schedules: [
    {
      id: "1641802",
      label: "",
    },
    {
      id: "7236420",
      label: "Shallow",
    },
    {
      id: "404",
      label: "Gone",
    },
  ],
  loadScheduleId: "7236420",
};

function snap(
  day: string,
  loadDue: number | null,
  totalVocab: number | null = null,
): StudyDailySnapshot {
  return {
    day,
    loadDue,
    renshuuDue: loadDue,
    todayVocab: null,
    totalVocab,
    xp: 0,
  };
}

test("readRenshuuProfile coerces string numbers and rejects bodies without studied counts", () => {
  assert.deepEqual(
    readRenshuuProfile({
      studied: {
        today_vocab: "37",
        today_all: 50,
        total_vocab: 4166,
      },
    }),
    {
      todayVocab: 37,
      todayAll: 50,
      totalVocab: 4166,
    },
  );
  // Renshuu sometimes double-encodes its JSON.
  assert.equal(
    readRenshuuProfile(
      JSON.stringify({
        studied: {
          today_vocab: 3,
        },
      }),
    )?.todayVocab,
    3,
  );
  assert.equal(
    readRenshuuProfile({
      studied: {
        today_vocab: 3,
      },
    })?.totalVocab,
    null,
  );
  assert.equal(readRenshuuProfile({}), null);
  assert.equal(
    readRenshuuProfile({
      studied: {},
    }),
    null,
  );
  assert.equal(readRenshuuProfile("not json"), null);
});

test("readRenshuuSchedules reads the documented { schedules } shape and skips rows without an id", () => {
  const schedules = readRenshuuSchedules(scheduleBody);
  assert.ok(schedules);
  assert.equal(schedules.length, 3);
  assert.deepEqual(schedules[0], {
    id: "7236420",
    name: "Shallow recognition",
    bookType: "vocab",
    frozen: false,
    dueToday: 42,
    newToday: 5,
    totalCount: 300,
    studiedCount: 250,
  });
  assert.equal(schedules[1].id, "1641802");
  assert.equal(schedules[2].frozen, true);
  assert.equal(readRenshuuSchedules(scheduleBody.schedules)?.length, 3);
  assert.equal(
    readRenshuuSchedules({
      nope: 1,
    }),
    null,
  );
});

test("renshuuScheduleUrl uses the book type, falling back to vocab", () => {
  assert.equal(
    renshuuScheduleUrl({
      id: "5",
      bookType: "kanji",
    }),
    "https://www.renshuu.org/lesson/c/5/kanji/",
  );
  assert.equal(
    renshuuScheduleUrl({
      id: "5",
      bookType: "conj",
    }),
    "https://www.renshuu.org/lesson/c/5/vocab/",
  );
});

test("buildRenshuuDailyStats reports configured schedules in order, labelled, skipping missing ids", () => {
  const schedules = readRenshuuSchedules(scheduleBody)!;
  const stats = buildRenshuuDailyStats(
    {
      todayVocab: 37,
      todayAll: 50,
      totalVocab: 4166,
    },
    schedules,
    settings,
  );
  assert.deepEqual(
    stats.schedules.map(s => [s.id, s.name, s.isLoadSchedule]),
    [
      ["1641802", "Genki", false],
      ["7236420", "Shallow", true],
    ],
  );
  assert.equal(stats.dueToday, 49);
  assert.equal(stats.vocabRemaining, 63);
  assert.equal(loadScheduleDue(schedules, settings), 42);
  assert.equal(loadScheduleDue(schedules, DEFAULT_RENSHUU_STUDY_SETTINGS), null);
});

test("buildRenshuuDailyStats reports every unfrozen schedule when none are configured", () => {
  const stats = buildRenshuuDailyStats(
    {
      todayVocab: 120,
      todayAll: 120,
      totalVocab: null,
    },
    readRenshuuSchedules(scheduleBody)!,
    DEFAULT_RENSHUU_STUDY_SETTINGS,
  );
  assert.deepEqual(
    stats.schedules.map(s => s.id),
    ["7236420", "1641802"],
  );
  assert.equal(stats.vocabRemaining, 0);
  for (const schedule of stats.schedules) {
    assert.ok(schedule.url.startsWith("https://www.renshuu.org/lesson/c/"));
    assert.equal(schedule.directUrl, schedule.url, "the renshuu.org link is already direct");
  }
});

test("loadIsStuck needs three day-to-day comparisons that didn't go down, on consecutive days", () => {
  const today = "2026-12-04";
  assert.equal(
    loadIsStuck(
      [
        snap("2026-12-01", 40),
        snap("2026-12-02", 40),
        snap("2026-12-03", 45),
        snap("2026-12-04", 45),
      ],
      today,
    ),
    true,
  );
  // One drop breaks it.
  assert.equal(
    loadIsStuck(
      [
        snap("2026-12-01", 40),
        snap("2026-12-02", 38),
        snap("2026-12-03", 45),
        snap("2026-12-04", 45),
      ],
      today,
    ),
    false,
  );
  // A missing day breaks it.
  assert.equal(
    loadIsStuck([snap("2026-12-01", 40), snap("2026-12-03", 45), snap("2026-12-04", 45)], today),
    false,
  );
  // An unknown reading breaks it.
  assert.equal(
    loadIsStuck(
      [
        snap("2026-12-01", 40),
        snap("2026-12-02", null),
        snap("2026-12-03", 45),
        snap("2026-12-04", 45),
      ],
      today,
    ),
    false,
  );
  // Nothing due is not a load problem.
  assert.equal(
    loadIsStuck(
      [snap("2026-12-01", 0), snap("2026-12-02", 0), snap("2026-12-03", 0), snap("2026-12-04", 0)],
      today,
    ),
    false,
  );
});

test("newWordsSinceLastSnapshot compares with the latest earlier day that has a total", () => {
  const snapshots = [
    snap("2026-12-01", null, 1000),
    snap("2026-12-03", null, null),
    snap("2026-12-04", null, 1100),
  ];
  assert.deepEqual(newWordsSinceLastSnapshot(snapshots, "2026-12-04", 1100), {
    added: 100,
    since: "2026-12-01",
  });
  assert.equal(newWordsSinceLastSnapshot(snapshots, "2026-12-04", null), null);
  assert.equal(
    newWordsSinceLastSnapshot([snap("2026-12-04", null, 1100)], "2026-12-04", 1100),
    null,
  );
});

test("renshuuSignals: vocab target, stuck load and the new-word spike", () => {
  const stats = buildRenshuuDailyStats(
    {
      todayVocab: 37,
      todayAll: 37,
      totalVocab: 1060,
    },
    readRenshuuSchedules(scheduleBody)!,
    settings,
  );
  const snapshots = [
    snap("2026-12-01", 40),
    snap("2026-12-02", 40),
    snap("2026-12-03", 41, 1000),
    snap("2026-12-04", 42, 1060),
  ];
  const signals = renshuuSignals(stats, snapshots, "2026-12-04");
  assert.deepEqual(
    signals.map(s => s.code),
    ["renshuu-vocab-target", "renshuu-load", "renshuu-new-word-spike"],
  );
  assert.match(signals[0].message, /37\/100/);
  assert.match(signals[1].message, /"Shallow"/);
  assert.match(signals[2].message, /60 more/);

  const calm = renshuuSignals(
    {
      ...stats,
      todayVocab: 100,
      vocabRemaining: 0,
      totalVocab: 1010,
    },
    snapshots.slice(2),
    "2026-12-04",
  );
  assert.deepEqual(calm, []);
});

test("Renshuu study settings parse defensively and normalise updates", () => {
  assert.deepEqual(parseRenshuuStudySettings(null), DEFAULT_RENSHUU_STUDY_SETTINGS);
  assert.deepEqual(parseRenshuuStudySettings("{bad"), DEFAULT_RENSHUU_STUDY_SETTINGS);
  assert.deepEqual(
    parseRenshuuStudySettings(
      JSON.stringify({
        dailyVocabTarget: "80",
        schedules: [
          {
            id: 7236420,
            label: " Shallow ",
          },
          {
            id: "7236420",
          },
          {
            id: " ",
          },
          "junk",
        ],
        loadScheduleId: "7236420",
      }),
    ),
    {
      dailyVocabTarget: 80,
      schedules: [
        {
          id: "7236420",
          label: "Shallow",
        },
      ],
      loadScheduleId: "7236420",
    },
  );
  const next = normalizeRenshuuStudySettings(settings, {
    loadScheduleId: "",
  });
  assert.equal(next.loadScheduleId, null);
  assert.equal(next.schedules.length, 3);
  assert.equal(
    normalizeRenshuuStudySettings(settings, {
      dailyVocabTarget: 50,
    }).loadScheduleId,
    "7236420",
  );
});
