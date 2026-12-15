---
name: triptap-api
description: Call the TripTap Japanese-study API (a learner's personal workspace) over HTTP. Use when planning or logging the learner's study day, answering exercises, recording reading progress, finding i+1 example sentences, analyzing grammar in a sentence, rating sentences, managing grammar points or goals, or queueing vocab for Renshuu.
---

# TripTap API

TripTap is one learner's private Japanese-study workspace. It ranks, filters and detects; **you are the
presenter**: you explain its answers and help the learner choose. Never invent grammar points, readings,
reasons, options or example sentences that are not in a response.

## Connecting

- **Base URL:** read `TRIPTAP_BASE` from the environment (e.g. `http://triptap.tailnet-name.ts.net:3000`,
  no trailing slash). If it is unset, ask the learner for it once; do not guess a host.
- **Auth:** none. TripTap is only reachable on the learner's private network (Tailnet). Send no token.
  A connection failure usually means you are off that network: say so and stop.
- **Format:** JSON in and out (`Content-Type: application/json`). Errors are `{ "message": "…" }`.
- **Health:** `GET $TRIPTAP_BASE/healthz` → `{ "status": "ok" }`.
- **The live spec is the contract:** `GET $TRIPTAP_BASE/docs/json` (OpenAPI 3; human view at `/docs`).
  Every route's `description` holds its write rules and error meanings. It is large (~2 MB): extract the one
  path you need (e.g. `jq '.paths["/api/study/plan"].post'`) instead of reading it whole.
- **Time zone:** the study routes take `tzOffsetMinutes`, JavaScript's `Date#getTimezoneOffset()` (minutes
  *behind* UTC: New York in winter = `300`, Tokyo = `-540`). Always send it, or "today" is UTC's today.

[references/endpoints.md](references/endpoints.md) indexes all ~260 routes by area. Start from the
workflows below; most conversations need only a handful of calls.

## Ground rules

1. **Read freely; write only when the learner did the thing or asked you to.** Each route's description
   says what it changes. Never tick, log, rate, queue or create on your own initiative.
2. **Use the ids and pre-filled calls TripTap gives you.** Copy ids (option ids, slot ids, section ids,
   property slugs) from responses; never construct one. When a response carries `actions`, use them
   instead of searching the API for another way.
3. **Unknown body fields are silently dropped, not rejected.** Check the response to confirm a write did
   what you meant.
4. **Status codes:** `400` your request is wrong: read the message, fix it, don't resend it unchanged.
   `404` the id doesn't exist (for study items: fetch daily-options again). `409` the action no longer
   applies (or, on create, a duplicate: the body names the `existing` row). `422` a target exists but can't
   be used. `502` an upstream service (Bookmarks app, Renshuu) failed; `503` it isn't configured or isn't
   ready. On 502/503 stop and tell the learner; don't loop or try other routes. (The grammar tokenizer's
   `503` is the one exception: it is warming up, so retry once after a few seconds.)
5. **Never write to the Bookmarks app directly**, only through TripTap's `/api/bookmarks/{id}/…`
   reading-state routes (its own whole-bookmark PATCH wipes data).
6. **Nothing here writes to Renshuu.** Renshuu is studied on renshuu.org; TripTap only reads it.

## Workflow 1: plan and run the study day

```
GET /api/study/daily-options?tzOffsetMinutes=300&limit=10
```

Call it once at the start (and again after any 400/404 that says ids changed). The compact response has:

- `status` (XP today vs goal, streak, `lowestArea`), `goals` + `goalStatus`, `signals` (machine-readable
  notes to mention, e.g. `renshuu-load`), `renshuu` (today's Renshuu numbers, or null).
- `fixed`: shown regardless. `dueSheets` (exercises due within 7 days), `questionOfTheDay`, `dailyTasks`,
  `scheduledToday`, `carriedOver`.
- `options`: ranked pool, best first. Quote each one's `reasons[].detail`; don't re-rank or add reasons.
- `paths`: ready bundles (`light-day`, `neglected-area`, `keep-going`, `mixed`) of option ids.
- `lineup`: what is already in Today's plan. Don't propose replacing it unless asked.
- `actions` (top level): each call once, with `{id}` placeholders, an example body and a note.

Then, as the learner decides:

| Learner says | Call |
|---|---|
| "Let's do these" | `POST /api/study/plan` `{ "optionIds": ["…", "…"] }` (append; `"replace": true` starts over) |
| "I did X" / "about to do X" | `GET /api/study/items/{id}` for that item's full detail and pre-filled calls, then use them |
| "Done" | `PATCH /api/study/plan/items/{id}` `{ "done": true }` |
| "Not today" | `PATCH /api/study/plan/items/{id}` `{ "deferTo": "YYYY-MM-DD" }` (daily tasks can't be deferred) |

`/api/study/items/{id}` returns the calls for logging a session (reading, listening, shadowing, drills),
marking book sections, setting Content Status, and answering an exercise. Replace `<placeholders>` and send
them as is. Plan writes return the refreshed daily options, so you don't need to GET again.

Long `url`s in options are shortened to `/api/study/go/{id}` (a 302 to the page in TripTap's UI); give
those to the learner as links.

Every option, due sheet, daily/scheduled/carried-over task, plan item, goal resource and Renshuu schedule
also has a `directUrl`: the item's own link in the app it comes from (the Renshuu or Bunpro lesson, the
video, the book's page), never shortened or sent through TripTap. Use it for "open directly" links in
reports. It is `null` when the item has no outside link (a grammar note, an exercise without a textbook
bookmark, a session started in TripTap): link `url` instead. Logging and ticking still go through TripTap.

## Workflow 2: exercises and the question of the day

- Question of the day: `fixed.questionOfTheDay` carries `questionSheetId`, `slotId` and pre-filled
  `answer` / `answerWithCorrection` actions.
- A due exercise: `GET /api/study/sheets/{id}/slots` lists every slot with its current answer; walk the
  learner through the unanswered ones.
- Save each with `POST /api/study/answer`
  `{ "questionSheetId": "…", "slotId": "…", "value": "<the learner's words, verbatim>" }`.
  Never put your own or a corrected answer in `value`. Add
  `"feedback": { "correct": false, "correction": "…", "reasoning": "…" }` **only when the learner asked you
  to check it**; it is stored as a correction they review later. `409` = the sheet is already complete.

## Workflow 3: reading progress on a book or video

1. `GET /api/bookmarks/{id}/reading` first (the id is a resource id from daily-options or an item's detail).
   It gives `sections` (reading order, with `parentId`), `nextUnread` ("where am I?"), `progress[]` and
   `choices[]` (Content Status with its valid `options`).
2. Then one of:
   - `PATCH /api/bookmarks/{id}/sections/{sectionId}` `{ "completed": true }` (a chapter cascades to its parts)
   - `PATCH /api/bookmarks/{id}/sections` `{ "upTo": "<section id>" }` or `{ "ids": [...] }` (all-or-nothing)
   - `PUT /api/bookmarks/{id}/progress/{propertySlug}` `{ "current": 120 }`: an absolute value, **not** an
     increment, and a `400` if that entry is `derived: true` (mark sections instead). The first write needs `total`.
   - `PUT /api/bookmarks/{id}/choices/content-status` `{ "values": ["<option from choices[].options>"] }`:
     only when progress clearly calls for it (finished the book) or the learner asks.

Every write is idempotent and returns the refreshed reading state. If a section write says the id is
ambiguous, retry with `?propertyId=` from the GET.

## Workflow 4: i+1 example sentences and feedback

```
GET /api/discovery/i-plus-one?target=食べる&simple=limit-one
```

- `target`: a word (conjugated forms are reduced), or a settled grammar point's id, rule slug
  (`te-shimau`) or title (`〜てしまう`). `targetKind` forces `vocab`/`grammar` (default `auto`).
- `quota`: `source:count` pairs over `renshuu`, `tatoeba`, `bank`, at most 10 each
  (default `renshuu:3,tatoeba:2`). `maxUnknown`: new parts per sentence including the target, 1–3 (default 2).
- `simple`: `include` (default), `limit-one` or `exclude` overly simple sentences (`simple: true` on each).
  `simpleGrammar`: the baseline grammar that doesn't count against simplicity, a JLPT level `n5`…`n1`
  and/or point ids or rule slugs, comma-separated, or `none` (default `n5`). `simpleSkipped` counts drops.
- `search`: alternate text to search for when a grammar target finds too little (e.g. `しまった`).
- `profileOverride`: per-call JSON, e.g. `{"vocab":{"走る":0.9}}`, when the learner says they know (≥ 0.7)
  or don't know something. Nothing is saved.

Present `sentences` **in the order returned**, explaining each one's `newParts` (target first, then extras,
each with a `span` and `label`). Each sentence names its `source`; show a Tatoeba sentence's `license` with
it; `fallback: true` marks an AI-lesson filler. When a quota falls short, say so from `shortfall`. Never add
sentences of your own or relax the filter. `grammar` already holds the analyzer's matches.

After the learner says how one felt:

```
POST /api/study/feedback
{ "text": "<sentence.text>", "ref": <sentence.ref>, "difficulty": "easy" | "i+1" | "hard",
  "target": <the target newPart's unit> }
```

Translate their words ("too easy", "just right", "lost me"). Tell them what moved, from `changes`. If
`suggestQueue` is non-empty, **offer** to queue those words; on yes, `POST /api/vocab/offer`.

## Workflow 5: grammar

- **Analyze a sentence:** `GET /api/grammar/analyze-sentence?sentence=…` (or POST `{ "sentence": … }` for long
  text). `matches` are only the learner's settled, rule-linked points. If `ambiguous: true`, present every
  reading with its `confidence`. Explain from `evidence`. Mention `unrecognized` spans as "not in your grammar
  list yet", never as confirmed grammar.
- **Search:** `GET /api/grammar-points?status=settled&q=ても`. `settled` is the learner's real list; `new`
  points are unreviewed AI suggestions, not their grammar.
- **Create (only when asked):** search first, then `POST /api/grammar-points` with at least `title`; set
  `nuance` whenever the form has several uses (は topic vs は contrast are separate points). A `409` returns
  the duplicate as `existing`: PATCH that instead. Default `status` is `settled`; send `"new"` when you are
  only proposing. `ruleSlug` (from `GET /api/grammar/rules`) is what makes a point show up in analysis and
  work as an i+1 target.
- **Edit (only when asked):** `PATCH /api/grammar-points/{id}` with just the changed fields; arrays are
  replaced whole. Link Renshuu with `{ "renshuuGrammarId": "184" }` (an id or a renshuu.org grammar link),
  found via `GET /api/renshuu/grammar/search?query=ましょう`. If several entries fit, let the learner choose.

## Workflow 6: goals

`PUT /api/study/goals` replaces the whole ordered list (max 3; the first is the main goal). Keep an existing
goal by sending it back with its `id`; the `goals.actions.setGoals` action in daily-options is pre-filled with
the current list. `grammarPointIds` come from `GET /api/grammar-points?status=settled&q=` (unknown ids → 400);
`resources[].sectionIds` from `GET /api/bookmarks/{id}/reading`. Progress on a goal is any logged work on its resources
(within its sections) or tagged with its grammar points; a goal with only learning areas counts XP in those
areas. When `goalStatus.streakReached` is true,
**ask** whether the main goal is done; only on a yes call `POST /api/study/goals/advance`.

## Workflow 7: vocabulary (the Renshuu queue)

The `vocab` table is a queue of words on their way into Renshuu, not a word bank.

- Queue words: `POST /api/vocab/offer` `{ "words": [{ "term": "…", "reading": "…", "meaning": "…" }] }`.
  Always 200; blocked and already-known words come back in `skipped`. Prefer this over `POST /api/vocab`.
- "I won't study that word": `POST /api/vocab-blocklist` `{ "term": "…", "reason": "won't study" }`. It then
  never counts as new, is never suggested and is never looked up.
- Dictionary: `GET /api/dictionary/search?keyword=…`.

## Workflow 8: tutor-lesson notes → study items

When the learner asks you to sort a tutor lesson's notes into words, sentences and grammar:

1. `GET /api/lessons/{id}`: read `notes`, `listeningNotes` and the already-flagged `wordNotes`.
2. Extract only what the notes contain: `words` (`{ word, reading?, meaning?, notes?, status?: shaky|unknown,
   queue? }`), `sentences` (`{ text, translation?, correction?, explanation?, actualMeaning? }`, where `text` is
   what the learner said and `correction` the tutor's version), `homework` (`{ title, notes? }`, the tasks the
   tutor set; assign books and sections afterwards in the app) and `grammar` (`{ title, nuance?, summary?,
   examples?: [{ jp, en }] }`). Never invent items.
3. Show the learner what you found and get their yes, then `POST /api/lessons/{id}/import` with the kept
   items. Duplicates are skipped and listed in the response. Grammar points arrive with status `new`.

## Other areas

Sentences (`/api/sentences?kind=bank|mine|practice`), writings, tutor lessons (`/api/lessons`), drill /
reading / listening / shadowing / theory sessions, corrections, kanji, culture notes, AI lessons, captures and
settings all follow plain REST (`GET` list, `POST` create, `GET/PATCH/DELETE /{id}`). See
[references/endpoints.md](references/endpoints.md), and read the route in `/docs/json` before your first write
to it. Settings routes and bulk/destructive routes (deletes, `/furigana/backfill`, Migaku imports, media
reconcile) change the learner's setup: use them only on an explicit request.

Every `/api/study/*` call is logged and visible to the learner on TripTap's LLM log page, so act as if they
will read it.
