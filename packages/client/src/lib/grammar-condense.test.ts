import type { GrammarCondenseExport } from "@sentence-bank/types";

import { describe, expect, it } from "vitest";

import {
  buildCondensePrompt,
  buildReviewRows,
  decisionsToApply,
  parseCondenseResult,
} from "./grammar-condense";

const SETTLED = "11111111-1111-4111-8111-111111111111";
const NEW_A = "22222222-2222-4222-8222-222222222222";
const NEW_B = "33333333-3333-4333-8333-333333333333";
const UNKNOWN = "44444444-4444-4444-8444-444444444444";

const data: GrammarCondenseExport = {
  settled: [
    {
      id: SETTLED,
      title: "〜たいんですが",
      nuance: "polite request opener",
      summary: null,
      tagName: null,
    },
  ],
  new: [
    {
      id: NEW_A,
      title: "〜たいんですが",
      nuance: "I would like to…",
      summary: null,
      tagName: null,
      examples: [],
      aiLessonTitle: "Café",
    },
    {
      id: NEW_B,
      title: "〜てもいいですか",
      nuance: "May I…",
      summary: null,
      tagName: null,
      examples: [],
      aiLessonTitle: "Café",
    },
  ],
};

describe("buildCondensePrompt", () => {
  it("drops the file's how-to header and appends the data", () => {
    const text = buildCondensePrompt(data);
    expect(text).not.toContain("Paste this prompt into an LLM");
    expect(text.startsWith("You are helping a learner")).toBe(true);
    expect(text).toContain(NEW_B);
  });
});

describe("parseCondenseResult", () => {
  it("reads JSON wrapped in a code fence with chatter around it", () => {
    const parsed = parseCondenseResult(
      `Here you go:\n\`\`\`json\n{"decisions":[{"id":"${NEW_A}","action":"drop"}]}\n\`\`\`\nDone.`,
    );
    expect(parsed).toEqual({
      ok: true,
      decisions: [
        {
          id: NEW_A,
          action: "drop",
        },
      ],
    });
  });

  it("reports text with no JSON, broken JSON, and JSON of the wrong shape", () => {
    expect(parseCondenseResult("sorry, I can't")).toMatchObject({
      ok: false,
    });
    expect(parseCondenseResult("{ not json }")).toMatchObject({
      ok: false,
    });
    const wrongShape = parseCondenseResult(`{"decisions":[{"id":"${NEW_A}","action":"delete"}]}`);
    expect(wrongShape.ok).toBe(false);
  });
});

describe("buildReviewRows", () => {
  it("gives every new point a row, defaulting to the proposal when it is usable", () => {
    const {
      rows, strays,
    } = buildReviewRows(data, [
      {
        id: NEW_A,
        action: "merge",
        intoId: SETTLED,
        reason: "same usage",
      },
      {
        id: NEW_B,
        action: "keep",
        nuance: "asking permission",
      },
    ]);
    expect(strays).toEqual([]);
    expect(rows.map(r => [r.initialAction, r.problem, r.target?.id ?? null])).toEqual([
      ["merge", null, SETTLED],
      ["keep", null, null],
    ]);
  });

  it("flags what the server would refuse and falls back to skip", () => {
    const {
      rows, strays,
    } = buildReviewRows(data, [
      // B is not kept in this batch, so it is not a valid merge target.
      {
        id: NEW_A,
        action: "merge",
        intoId: NEW_B,
      },
      {
        id: UNKNOWN,
        action: "drop",
      },
      {
        id: SETTLED,
        action: "drop",
      },
    ]);
    expect(rows[0].initialAction).toBe("skip");
    expect(rows[0].problem).toMatch(/merge target/);
    // No decision at all for B.
    expect(rows[1].initialAction).toBe("skip");
    expect(rows[1].problem).toMatch(/no decision/);
    // Decisions about ids that aren't new points never become rows.
    expect(strays.map(s => s.id)).toEqual([UNKNOWN, SETTLED]);
  });

  it("does not flag a point whose first decision is fine and second is a duplicate", () => {
    const {
      rows,
    } = buildReviewRows(data, [
      {
        id: NEW_B,
        action: "keep",
      },
      {
        id: NEW_B,
        action: "drop",
      },
    ]);
    expect(rows[1].initialAction).toBe("keep");
    expect(rows[1].problem).toBeNull();
  });
});

describe("decisionsToApply", () => {
  const {
    rows,
  } = buildReviewRows(data, [
    {
      id: NEW_A,
      action: "merge",
      intoId: SETTLED,
    },
    {
      id: NEW_B,
      action: "keep",
      nuance: "asking permission",
    },
  ]);

  it("sends untouched rows exactly as proposed", () => {
    expect(decisionsToApply(rows, {})).toEqual([
      {
        id: NEW_A,
        action: "merge",
        intoId: SETTLED,
      },
      {
        id: NEW_B,
        action: "keep",
        nuance: "asking permission",
      },
    ]);
  });

  it("sends nothing for a skipped row and a bare decision for an overridden one", () => {
    expect(decisionsToApply(rows, {
      [NEW_A]: "skip",
      [NEW_B]: "drop",
    })).toEqual([
      {
        id: NEW_B,
        action: "drop",
      },
    ]);
    // Overriding a merge with keep must not carry the merge's intoId along.
    expect(decisionsToApply(rows, {
      [NEW_A]: "keep",
      [NEW_B]: "skip",
    })).toEqual([
      {
        id: NEW_A,
        action: "keep",
      },
    ]);
  });
});
