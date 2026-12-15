# sentence-bank — Architecture & Conventions

## Project summary

A full-stack TypeScript monorepo: a personal **Japanese language-learning workspace**. The original
"bank of example sentences" is now just the seed feature — the app spans ~25 feature areas (lessons,
AI-generated lessons, answer/question sheets, drill/listening/reading/shadowing sessions, writing +
corrections, tutors, sources, vocab/grammar/culture, OCR capture, Anki/Renshuu export) backed by ~28
database tables. See **Domain map** below before hunting for where something lives. Built with pnpm
workspaces, mirroring the tooling and architecture of
[course-tracker](https://github.com/emilyeserven/course-tracker).

> **Naming:** the product/repo is **TripTap**, but the internal package scope, the API title, and this
> doc's history use the older name **`sentence-bank`** (`@sentence-bank/*`). They refer to the same
> project; don't "fix" the mismatch without an intentional, repo-wide rename.

## Tech stack

- **Runtime & build:** Node 22, pnpm 10, TypeScript 5.9 (strict, ES2022, `moduleResolution: bundler`)
- **Frontend:** React 19, Vite, TanStack Router/Query/Form, Tailwind CSS 4
- **Backend:** Fastify 5, Drizzle ORM, PostgreSQL, Swagger UI
- **Testing:** Vitest + Testing Library (client), Node test runner (middleware)
- **Lint & format:** oxlint (`.oxlintrc.json`) + oxfmt (`.oxfmtrc.json`)

## Monorepo layout

Four packages under `packages/`:

- **types** (`@sentence-bank/types`) — shared TypeScript definitions; builds to `dist`.
- **middleware** (`@sentence-bank/middleware`) — Fastify API. Layered `src/`: `db/` (Drizzle schema +
  client + seed), `routes/`, `services/`, `tests/`, `app.ts`, `index.ts`.
- **client** (`@sentence-bank/client`) — React frontend. `src/`: `routes/` (file-based), `components/`,
  `hooks/`, `lib/`, `stores/`, `test-utils/`.
- **gateway** (`@sentence-bank/gateway`) — Fastify reverse proxy, the production entrypoint (`server.js`).

Build order: types → middleware → client. The gateway has no build step.

## Domain map

Each feature is a **vertical slice** with a very consistent shape — learn it once and every feature is
navigable:

```
packages/types/src/<feature>.ts        # wire contract: <Entity> + Create<Entity>Input + Update<Entity>Input
packages/middleware/src/routes/<f>.ts  # Fastify plugin `xRoutes` (inline JSON schemas); registered in app.ts
packages/middleware/src/services/<f>.ts# all Drizzle/DB access lives here (routes never touch the db directly)
packages/middleware/src/db/schema.ts   # the pgTable(s) for the feature
packages/client/src/hooks/useX.ts      # TanStack Query wrapper over the API
packages/client/src/routes/<f>.*.tsx   # file-based TanStack Router: <f>.index / <f>.new / <f>.$id(.index/.edit)
packages/client/src/components/X*.tsx  # XForm / XCard / XView for the feature
```

Multi-table or external-proxy features use a service **directory** instead of a single file
(`services/bookmarks/`, `services/ocr/`). Middleware resolves `@/*` → `src/*`.

| Feature | Client route(s) | MW route / service | What it is |
|---|---|---|---|
| Sentences (bank / mine / practice) | `sentences.*` (`index` with `?view=`, `new`, `import`, `$id`, `$id.edit`; the old `/my-sentences` and `/practice` addresses are legacy routes) | `sentences.ts` (+ `sentence-vocab`, `furigana`) | **One `sentences` table for every sentence**, discriminated by `kind` (`bank` reference examples · `mine` learner-written with the needs-correction flow · `practice` study cards with passes and breakdowns). All facets are nullable columns on the one row; `derived_from_id` is the self-FK lineage (practice card ← bank sentence, mine ← practice output, promoted bank row ← mine). One API (`/api/sentences?kind=…` + lineage/state filters), one wire type (`types/src/sentence.ts` — which also records that this merge deliberately reversed an earlier decision against it). **Trust is recorded separately from `kind`** (`types/src/sentence-provenance.ts`, which holds the pure rules): `authorship` (`me`/`published`/`sentence_bank`/`ai`, null = unknown, never guessed), `text_level` (`graded`/`native`, an override — null inherits the Origin's via `effectiveTextLevel`), `sort_state` (`unsorted`/`kept`/`set_aside`), and `external_provider` + `external_id` (the Tatoeba/Renshuu entry it was imported from; `sentenceBankUrl` links Tatoeba, Renshuu has no public per-sentence page). Create defaults live in `defaultAuthorship`/`defaultSortState`, and a derived row inherits its parent's authorship in the service. Client: `SentenceTrustBadges`, `SortStateToggle`, `SentenceTrustFields`, filters in `lib/sentence-trust.ts`. The list page renders per-kind views behind tabs; detail/edit pages branch on `kind` (mine → corrector, practice → 6-tab autosaving worksheet). |
| Writings / My Writing | `my-writing.*` | `writings.ts` | Free writing with inline corrections (promotable to My Sentences). |
| Writing Prompts | `writing-prompts.*` | `writing-prompts.ts` | Reusable prompts, snapshotted onto a writing. |
| Lessons | `tutor-lessons.*` | `lessons.ts`, `lesson-import.ts`; `hermes.ts` → `services/hermes/` | Tutor-lesson records: sections, word notes, linked answer sheets, and **homework** (`homework` jsonb: items with a done flag, each assigned to Library resources + their sections via the goals' `{ resourceId, sectionIds }` shape; `normalizeHomework` in `types/src/lesson.ts` is shared by the API and the editor; `LessonHomework.tsx`). **Notes import** (`LessonNotesImport` on the view page): paste-JSON like AI lessons. The client builds a prompt from `client/src/content/lesson-import-prompt.md` plus the lesson's notes (`lib/lesson-import.ts`), the learner runs it in any LLM (or clicks "Run with Hermes"), and the answer is parsed with `parseLessonImport` and previewed in `LessonImportReviewDialog`; nothing is written until Apply, which posts the kept items to `POST /api/lessons/:id/import` (`services/lesson-import.ts`): flagged words (optionally offered to the vocab queue), homework items (title + notes only; the learner assigns resources afterwards, since the LLM can't know Library ids), mine-kind sentences with `lessonId`, and grammar points with status `new`. Contract + duplicate rules (`lessonImportSchema`, `planLessonImport`, shared by the dialog and the service) are in `types/src/lesson-import.ts`. The optional **Hermes gateway** (`HermesGatewayCard`, `/api/settings/hermes`, URL + masked key + model) is the learner's own Hermes Agent API server; `POST /api/hermes/complete` sends one prompt to its OpenAI-compatible `/v1/chat/completions` server-side and returns the reply text, writing nothing. |
| AI Lessons | `ai-lessons.*` | `ai-lessons.ts` | AI-generated bundles: vocab, grammar, source sentences, culture cards. |
| Grammar Points | `grammar.*` — the index lists notes plus settled AI-lesson points (`GrammarPointCard`); `$id` loads the **point** and renders `GrammarNoteView` for a note-backed one or `GrammarPointView` otherwise, with `GrammarPointPanel` (Renshuu id) on both; `grammar.condense.tsx` is the condensing review screen | `grammar-points.ts` | The **master grammar type**. `grammar_points` holds every `grammar_notes` row (`origin: note`, arriving `settled`) and every `ai_lesson_grammar` row (`origin: ai_lesson`, arriving `new`) **under its original id**, so nothing needs remapping. `POST /api/grammar-points` creates a point directly (origin `created`, `settled` by default, 409 on a duplicate title + nuance). Otherwise the two old tables are still the write path; the service re-syncs from them on read (`syncGrammarPoints`) until readers move over, after which they get dropped. `status` (`settled`/`new`/`merged`/`dropped`) is the slop guard. The **condensing pass** is paste-JSON like AI lessons: `GET /condense/export` → an LLM runs `client/src/content/grammar-condense-prompt.md` → `POST /condense/apply`; the rules (only `new` points are decided, a merge only adds examples/tag/Renshuu id to its target) are the pure `planCondense` in `types/src/grammar-point.ts`. `renshuuGrammarId` links the matching renshuu.org grammar entry (writes take the id or a page link, `parseRenshuuGrammarId` in `types/src/renshuu-grammar.ts`; the wire type adds a derived `renshuuGrammarUrl`; `GET /api/renshuu/grammar/search` finds the id and `GrammarPointPanel` links a result in one click); `ruleSlug` is the sentence analyzer's rule for the point. The review screen (`GrammarCondenseReview` + `lib/grammar-condense.ts`) runs the same `planCondense` client-side, so a row is flagged exactly when the API would refuse it, and nothing is written until Apply. |
| Culture Notes | `culture.*` | `culture-notes.ts`, `culture-topics.ts` | Unified Culture page: user-authored bilingual notes (optional EN/JA bodies, at least one — service-enforced) alongside AI-lesson culture cards. Both are tagged by id (jsonb, no FK) into the flat `culture_topics` taxonomy (manager at `/culture/topics`); AI cards get tagged via `PATCH /api/ai-lesson-culture/:id`. |
| Vocab (the Renshuu queue) | `vocabulary.tsx` (`?tab=`) | `vocab.ts`, `vocab-queue.ts` (+ `services/renshuu/words.ts`) | **Renshuu is where vocabulary is studied; the `vocab` table is the queue of words on their way there**, not a second word bank. `queue_state` (`queued`/`added`/`ejected`) is where a word stands and `renshuu_status` (`unchecked`/`available`/`studying`/`not_found`) is what Renshuu said, which splits the queue into "To add to Renshuu" (copy the list, paste into Renshuu's bulk import, mark added) and "Not in Renshuu" (add there by hand). Nothing is ever written to Renshuu. Ejecting a word also writes `vocab_blocklist`; `POST /api/vocab/offer` (`offerWords`) is the intake every word source should use, skipping blocked and already-known words, and plain `POST /api/vocab` (409) and `/bulk` (silently dropped) honour the blocklist too. `POST /api/vocab/renshuu-check` is a read-only lookup (`/v1/word/search`) whose response shape comes from third-party docs, so `readRenshuuWordSearch` parses defensively and returns null rather than a false "not found". The pure rules (`isBlockedWord`, `isSameWord`, `vocabQueueTab`) live in `types/src/vocab-queue.ts`. AI-lesson vocab stays in its own table and shows on the "AI lesson words" tab with a Queue action. |
| Kanji | `kanji.index.tsx`, `kanji.$char.tsx` | `kanji.ts` → `services/kanji/` | Per-character view of the corpus. **Derived on read** like XP — scanning `sentences` (all kinds; for mine-kind rows the correction when there is one), `vocab`, `dialogues` (parsed `lines`, *not* `script`, or speaker names dominate) and `writings` yields per-kanji counts, first/last seen, and every item containing it; the only stored state is the learner's `new`/`learning`/`known` mark in `kanji_status`. The character predicates live in `types/src/kanji-chars.ts`: `HAS_KANJI_RE`/`hasKanji` is the furigana gate (includes 々, shared with `SentenceForm`/`FuriganaEditor`/`SentenceCardTools`), while `isKanji`/`extractKanji` index kanji proper — `Script=Han` minus the ideographic marks 々〆〇〻, which carry Han but aren't characters to learn. |
| Answer Sheets | `attempts.*` | `answer-sheets.ts` | Filled-in answers to a question sheet, with corrections. |
| Question Sheets / Book Exercises | `exercises.*` | `question-sheets.ts` | Worksheet/exercise definitions; optional Textbooks bookmark + due date. Can be tagged with Grammar-source tags (`grammarTerms`, same `SentenceTermRef` as sentences) — tagged sheets surface on the matching grammar note (`GrammarNoteView`), and the tags show on the sheet + its answer sheets. |
| Drill Sessions | `drill-log.*` (`reasons`, `stats`) | `drill-sessions.ts`, `drill-reason-categories.ts` | Timed drills logging mistakes against a shared reason taxonomy. |
| Listening Sessions | `listening-sessions.*` | `listening-sessions.ts` | Listen-along on a bookmark video + timestamped notes. |
| Shadowing Sessions | `shadowing-sessions.*` | `shadowing-sessions.ts` | Listen-and-shadow with segment loops + timestamped notes. |
| Sentence Lists | `sentence-lists.*` | `sentence-lists.ts` | Named, general collections of sentences (any kind), stored as an inline id array in the `shadowing_lists` table (kept its old name). Formerly "Shadowing Lists": fitness to shadow is now a per-sentence, three-state `sentences.shadowable` (`true`/`false`/`null` undecided); `effectiveShadowable` in `types/src/shadowable.ts` reads an undecided, uncorrected mine-kind sentence as not shadowable. A shadowing session started from a list skips members that aren't shadowable. Picker: `ShadowableToggle`. |
| Dialogues | `dialogues.*` | `dialogues.ts` | Multi-speaker scripts (`話者：セリフ`, `：` or `:`) rendered as chat bubbles (`ui/chat-bubble.tsx`). The parser + reconciler live in `types/src/dialogue.ts` so the API and the live form preview agree; `私`/`Me` (plus per-dialogue `selfSpeakers`) render on the right. Speakers can be hidden for practice (view-only); a line's `hint` is shown in place of the words while hidden, so the learner still knows what the turn is for. A self-written dialogue can be flagged `countsTowardXp` to earn XP in a chosen `learningArea`. |
| Reading Sessions | `reading-sessions.*` | `reading-sessions.ts` | Reading logs: translation/summary + shaky-word notes. |
| Tutors | `tutors.*` | `tutors.ts` | Lightweight person entity that lessons associate with. |
| Sources | `origins.*` | `sources.ts` | Source taxonomy (book/show/article) referenced by sentences, vocab, captures. Nests to any depth via `parentId` (magazine → issue → the page a few captures came from), and every tier keeps its own `url`. The traversals (`sourceAncestors`, `sourceChildren`, `sourceDescendants`, `flattenSourceTree`, `wouldCreateSourceCycle`) live in `types/src/source-tree.ts` so the API's cycle guard and the client's trees/pickers agree; deleting a parent clears the link rather than cascading. `textLevel` (`graded`/`native`) is set on any tier and inherited down the tree (`sourceTextLevel`); a source's sentences inherit it unless they override it. Filtering by a source anywhere in the client matches its whole subtree (`client/src/lib/source-options.ts`). |
| Captures / OCR | `capture.tsx`, `captures.*` | `captures.ts`, `ocr.ts`, `parse-templates.ts` | Image → OCR → cleaned-blocks workbench → mine sentences/vocab. |
| Anki / Renshuu | `anki.tsx`, `renshuu.tsx` | *(client-only; `lib/anki.ts`, `lib/renshuu.ts`)* | Export bank rows to Anki TSV / Renshuu bulk-import. |
| Migaku Import | `migaku-import.*` | `migaku-import.ts` → `services/migaku/` | Upload a Migaku/Anki `.apkg`, review parsed cards, commit to sentences/vocab with media in S3/Garage (`services/media/`). The Migaku "Sentence" note type (`migaku-model.ts`, detected by `isMigakuModel`) maps each note to a **focus Vocab + its example Sentence(s), linked via `sentence_vocab`** — grouped review UI (`MigakuNoteReview`); any other `.apkg` uses the generic single-row path (`MigakuCandidateTable`). Committed rows are stamped with `migaku_import_id`, and "Delete cards" (`DELETE /api/migaku-imports/:id/cards`) deletes by that id, never by the `deck:<name>` tag, since imports can share a deck name; deck-tagged legacy rows with no id are kept and counted (`planDeckDeletion` in `services/migaku/deck.ts`). |
| Settings | `settings.tsx` | `settings.ts` | OCR keys + Renshuu key (masked) + bookmarks channel config; DB overrides env. |
| Renshuu examples | *(Renshuu tab in the drill-mistake picker; `RenshuuImportDialog` on the Sentences bank view)* | `renshuu.ts` → `services/renshuu/` | Read-only proxy to renshuu.org's example-sentence bank (`/v1/reibun/search`, Bearer key). Renshuu over-kanjifies, so `orthography.ts` rewrites conventionally-kana words (`此の`→`この`, `為る`→`する`) and furigana is generated on the normalized text; import single results or in bulk into the bank. |
| i+1 Discovery + study feedback | *(API only, for the LLM agent)* | `discovery.ts` → `services/discovery/`; `study-feedback.ts` → `services/study-feedback/`, `services/renshuu/word-cache.ts` | `GET /api/discovery/i-plus-one?target=…` finds example sentences whose only new parts are the target (a word, or a settled grammar point that is linked to an analyzer rule) plus at most `maxUnknown − 1` extras (default 2, i.e. i+2), and returns `newParts` (span, unit, status `new`, or `known` only on an already-known target, label) and `source` (the pool it came from, stamped by the orchestrator, so a caller can check the quota) for each. Each sentence also carries `simple` (`isOverlySimple` in `types/src/discovery.ts`: 7 characters or fewer without punctuation, or at most one content word besides the target and no other grammar point outside the learner's simple-grammar baseline), and `?simple=limit-one|exclude` keeps at most one or none of them (default `include`), counting the rest in `simpleSkipped`. The baseline is `?simpleGrammar=` (default `n5`: a JLPT level and/or point ids or rule slugs, or `none`; `parseSimpleGrammar`/`isBaselineGrammar`), with each analyzer rule's level in `services/grammar-analysis/rule-levels.ts` (a test keeps it in step with `RULES`). Pools (`sources.ts`): Renshuu + Tatoeba through the existing proxies (cached a day per search), the bank (`ILIKE` on a dictionary-form stem, plus the grammar point's tag; never `authorship` `me`/`ai` or set-aside rows), and AI-lesson sentences **only as a fallback fill** for a shortfall; `mine` sentences are never candidates. The learner profile (`profile.ts`) is **derived on read**: Renshuu's studied words, **cached as they are met** rather than synced (a learner has thousands, and a bulk read would use up Renshuu's rate limit): discovery and feedback pass the content words of the sentences they handle to `lookUpUnknownRenshuuWords` (`profile.ts`), which picks the ones the profile doesn't know and that aren't queued (`unknownWordsForRenshuu`, most frequent first) and `services/renshuu/word-cache.ts` looks up at most 8 per call without a fresh `renshuu_word_cache` row (`GET /v1/word/search`, the vocab queue's `lookupRenshuuWord`; a `studying` answer is kept for good (words rarely stop being known), `available` 7 days, `not_found` 30; an unreadable answer isn't stored; a 429 pauses lookups 15 min; a failure never fails the call), applies them to this call's profile and stores them for the next build; a word studied in Renshuu simply counts as known (1, no learning/known distinction), the vocab queue (queued 0.2, added counts as known too, ejected/blocklisted ignored — the blocklist doubles as TripTap's **"Won't study"** mark, since Renshuu has no field for hidden terms: a blocked word never counts as new, is never blamed, suggested or looked up, and blocking/unblocking invalidates the profile cache), lemmas of practice/mine/bank sentences (0.8/0.75/0.7, corpus cached 10 min), goal grammar points 0.5 and completed-goal ones 0.9; any other vetted point counts as known. On top of that it folds every **`study_feedback`** event in order: `POST /api/study/feedback` (easy / i+1 / hard) is an append-only log, and the pure reducer `applyFeedbackEvent` (`services/study-feedback/mastery.ts`) moves the target toward 0.9/0.6/0.3 at rate 0.3, the other units toward 1 at 0.05 on easy, and blames the least-known other unit on hard (toward 0.5, only downward), returning `suggestQueue` for a blamed word in neither Renshuu nor the queue. Known is ≥ 0.7 (`KNOWN_THRESHOLD`); `profileOverride` (JSON, per call) covers "what if". The pure rules (`assessCandidate`, `scoreCandidate`, `fillQuotas`) are in `select.ts`; `parseQuota` is in `types/src/discovery.ts`. |
| Handwriting | *(pencil toggle inside `WordLookup`; `HandwritingPad.tsx` + `lib/handwriting.ts`)* | `handwriting.ts` → `services/handwriting/` | Draw-to-lookup for the dictionary: canvas strokes → proxy → ranked candidate characters, appended to the search box one at a time so a word can be built up. Wire types are provider-neutral (`HandwritingStroke`); the upstream ink encoding stays in the service. |
| Today / Today's Plan | `index.tsx` | `settings.ts` (`/api/settings/start`, `/api/settings/profile`) | The daily lineup (`DailyLineup`, one JSON settings value) is hand-built from a ranked suggestion pool. The **ranker** (`buildStartSuggestions`), the daily-task resolver and the **daily question** queue are pure functions in `types/src/start-plan.ts` and `types/src/daily-question.ts` (with their slot/completion and resource-tag helpers in `answer-sheet-slots.ts` / `bookmark-resource-tags.ts`), shared so the LLM-facing endpoint ranks exactly like the page. The `client/src/lib/` files of the same names are thin re-exports. **LLM study API:** `GET /api/study/daily-options` (`routes/study.ts` → `services/study-plan/`) gathers the ranker's inputs server-side and shapes them with the pure `buildDailyStudyOptions` (`types/src/study-options.ts`): structured `reasons`, absolute `url`s (from the `study.publicBaseUrl` setting), pre-built `paths`, and per-item `actions` (filled-in example calls) so the LLM never searches the API. Goals sit in their own block, never merged into options: `profile.goals` is one **main** goal plus up to two queued **sub** goals, each with `grammarPointIds` (grammar_points ids; older goals' grammar tags are mapped through `tagId` on read) and `resources` (`{ resourceId, sectionIds[] }`). `PUT /api/study/goals` replaces the list (unknown point ids → 400) and `POST /api/study/goals/advance` archives the main goal into `profile.completedGoals`; both return the refreshed day. `goalStatus.streakDays` counts days in a row with progress on the main goal (a session or dialogue on an attached resource, inside its attached sections when it names one; an attempt at an exercise on that resource or tagged with one of its points, on the attempt's own day and its last-edit day; an edit to one of its notes; a mine/practice sentence, practice pass, writing or reading-session line tagged with one of its points; and, for an area-only goal with no points or resources, XP in one of its learning areas, from the 14-day `dailyAreas`), and 5 sets `streakReached`. Those rules are pure in `types/src/study-goals.ts`; `services/study-plan/goals.ts` gathers the activity. `GET /api/grammar-points?q=` searches points for the LLM. `POST /api/study/answer` (the older `/daily-question/answer` path still works) saves any exercise slot into the sheet's working attempt, with optional feedback stored as the entry's correction; `GET /api/study/sheets/:id/slots` lists the slot ids with current answers. **Plan writes:** `POST /api/study/plan` commits option ids (resolved against `planPool`, the same ranking) to today's lineup and `PATCH /api/study/plan/items/:id` ticks (`done`) or defers (`deferTo`) a plan item, daily task, scheduled task or carried-over item; the rules are the pure `commitPlan` / `updatePlanItem` in `types/src/study-plan-writes.ts`, which the client's `lib/daily-lineup.ts` re-exports its item helpers from, and every option and plan item in daily-options carries the matching `addToPlan` / `markDone` / `notToday` actions. **Compact by default:** daily-options returns the compact shape (`compactDailyStudyOptions`, `types/src/study-options-compact.ts`): calls listed once in a top-level `actions` with `{id}` placeholders, no per-item `actions`, resources/sections cut to id + title, and links over 100 chars replaced by `GET /api/study/go/:id` (302 to the full link). An item's full detail and pre-filled calls come from `GET /api/study/items/:id` (`studyItemFollowUp`, which resolves options, plan items, carried-over items, daily/scheduled tasks and goal resources' `itemId`). `?verbose=true` gives the full `DailyStudyOptions`; the Today page uses it. **Renshuu stats:** daily-options also reads Renshuu (`/v1/profile` + `/v1/schedule`, `services/renshuu/stats.ts`; `?renshuu=false` skips it, which the Today page does) into a `renshuu` block, records one row per learning day in `study_daily_snapshots` (due counts keep the day's first reading, vocab counts and XP the latest; `services/study-plan/renshuu.ts`), and turns the old `daily_study_check.py` warnings into signals (`renshuu-vocab-target`, `renshuu-load`, `renshuu-new-word-spike`). The daily target, reported schedules and watched load schedule are `renshuu.study` settings (`RenshuuStudyCard`); the parsers and signal rules are pure in `types/src/renshuu-stats.ts`. Every `/api/study/*` call and bookmark write-back is logged to `study_api_log` (root `onSend`/`onResponse` hooks, 30-day retention) and shown on the **LLM log** page (`/llm-log`). |
| Bookmarks | *(pickers/cards in forms + settings)* | `bookmarks.ts` → `services/bookmarks/`; `bookmark-reading.ts` → `services/bookmarks/reading.ts` | Proxy to the external bookmarks app for tag/taxonomy terms (see below). The reading-state proxy (`GET /api/bookmarks/:id/reading`, `PATCH …/sections[/:sectionId]`, `PUT …/progress/:property`, `PUT …/choices/:property`) wraps the bookmarks app's single-value writes; properties go by id or slug (`content-status`), every write returns the refreshed reading state, and an upstream 4xx keeps its status and message. Never use the upstream whole-bookmark PATCH for these: it replaces every value of a type. |
| Themes | `themes.tsx` (manager, linked from the Sentences page) | `themes.ts` | **TripTap's own tag list for what an item is about** (travel, work, food…) — the second tag dimension. Channels (`SentenceTermRef`) keep coming from the bookmarks app; themes live here in a flat `themes` table, referenced by id from a jsonb `theme_ids` array with no FK (the culture-topics precedent), so deleting a theme just stops it rendering. Currently on `sentences` (all kinds): `ThemePicker` in `SentenceForm`/`MySentenceForm` (inline create), `ThemeBadges` on the cards, and a Theme filter on the bank view. `resolveThemes` in `types/src/theme.ts` drops ids whose theme is gone. |

**Agent skill:** `skills/triptap-api/` is the installable skill outside agents use to call this API. When a
route an agent would use changes (a new workflow, a new rule in a route `description`), update its
`SKILL.md` by hand; its `references/endpoints.md` route index is generated
(`pnpm --filter=@sentence-bank/middleware skill:endpoints`) and `agent-skill.test.ts` fails when it drifts.

Root layout is `routes/__root.tsx`. The home page (`routes/index.tsx`, `/`) is **Today**. The exhaustive tile index of every destination is `routes/all.tsx` (`/all`,
"All pages"), linked from the sidebar footer. The Swagger UI at
`/docs` (built in `app.ts`) is the fastest way to see the full live API surface and its tags.

**Client cross-cutting bits:** Zustand `stores/` (`displayStore` theme/text-size/furigana prefs,
`uiStore` study level, `pageTitleStore` via `usePageTitle`); the TipTap code in `lib/tiptap/` is a
**track-changes correction editor** (`CorrectMark`/`IncorrectMark`, `trackChanges.ts`), not general
prose — consumed by `SentenceCorrector`. The middleware `services/furigana.ts` wraps kuroshiro and
emits a compact `FuriToken[]` so the client renders `<ruby>` without trusting raw HTML.

## Glossary — one word, one meaning

The UI and the **page URLs** use the names below. **The code, tables and API still use the older
names** in the right column; that mismatch is deliberate (the API is called by outside LLM clients and
the tables hold data, so renaming them buys little and risks a lot), so don't "fix" one side in
passing.

**Old page addresses never get a stub route.** Every renamed or retired URL is one entry in
`types/src/legacy-routes.ts` (`RENAMED_ROUTE_PREFIXES` for whole families, an exact table for list
pages that became a tab or view), applied by the router's `rewrite.input` in `client/src/main.tsx`
before matching. When a page URL changes, add the old prefix there; `lib/legacy-routes.test.ts` fails
if an old name shadows a live route or points at a missing one. When adding a feature, pick its UI word from this list rather than
reusing a word that already means something else — "source", "practice", "lesson", "daily" and "notes"
each used to cover several unrelated things.

| UI name | What it is | Code / URL name |
|---|---|---|
| Today | The daily planner page (XP, suggestions, the plan); it is the home page | `StartPage` at `/`, `startSomething`, `settings/start` |
| All pages | The tile index of every destination | `/all`, `allNavSections` |
| Today's plan | The ordered, locked-in list of what to do today | `DailyLineup`, `lineup` |
| Question of the day | One exercise question served at a time | `daily-question` |
| Daily tasks | Recurring things to do every day (e.g. flashcards) | `DailyTask` |
| Inbox | Everything flagged for later | `attention` (URL `/inbox`) |
| Tutor Lessons | Records of tutoring sessions | `lessons` (URL `/tutor-lessons`) |
| AI Lessons | AI-generated study units; kept separate from curated material on purpose | `ai-lessons` |
| Theory Sessions | Logged theory/grammar study time | `theory-sessions`, XP feature `theoryStudy` |
| Shadowing Sessions | Logged shadowing sessions | `shadowing-sessions` |
| Drill Log | Mistakes logged from drills run elsewhere | `drill-sessions` (URL `/drill-log`) |
| Drill mistake reasons | The taxonomy drill mistakes are tagged with | `drill-reason-categories` |
| Exercise | A reusable textbook/worksheet exercise definition | `question-sheets`, `QuestionSheet` (URL `/exercises/$id`) |
| Attempt | One dated, filled-in go at an exercise | `answer-sheets`, `AnswerSheet` (URL `/attempts/$id`) |
| Breakdowns | Sentence study cards with the worksheet | `sentences` with `kind: "practice"` |
| Mistake Review | The correction-triage pipeline | `corrections` (URL `/mistake-review`) |
| To triage | The queue of corrections waiting in Mistake Review (not the Inbox) | corrections inbox |
| Mistake pattern | A named, recurring error category | `rule-tags`, `RuleTag` |
| Contrast set | The minimal-pair card set a recurring mistake pattern earns | `rule-groups`, `RuleGroup` |
| Phrase card | The card a collocation correction produces | `chunk-cards`, `ChunkCard` |
| Flagged words | Words noted mid-session, waiting to be banked | `wordNotes`, `WordNote` |
| Library | Books, shows and articles from the bookmarks app | `collections` (URL `/library`), bookmark "resources" |
| Origin | Where a sentence, vocab item or capture came from (local table) | `sources` (URL `/origins`), `sourceId` |
| Written by | Who produced a sentence's Japanese (you, a real source, a sentence bank, AI) | `authorship`, `SentenceAuthorship` |
| Text level | Graded for learners or native; set on an Origin, inherited by its sentences | `textLevel`, `TextLevel` |
| Sorted | Whether you have looked at a sentence: Unsorted, Kept, Set aside | `sortState`, `SentenceSortState` |
| Tag channel | One of the four bookmarks-backed tag pickers | `bookmarks.*Source` settings, `SentenceTermCategory` |
| Corrected by | Who made a correction (tutor, native speaker, app, self) | `CorrectionSource`, `corrections.source` |

## Key commands

```
pnpm dev              # Postgres (Docker) + apply migrations + all packages concurrently
pnpm build            # build types → middleware → client
pnpm test             # run all tests
pnpm typecheck        # strict type checks
pnpm lint:fix         # auto-fix oxlint issues (always run from the repo root)
pnpm format           # oxfmt: format in place (CI runs format:check)
pnpm verify:changed   # lint/format check/typecheck/test only changed packages
pnpm fallow           # dead-code / duplication / complexity audit
pnpm studio           # Drizzle Studio
pnpm db:generate      # generate a versioned SQL migration from the schema (commit the result)
pnpm db:migrate       # apply committed migrations to the local database
```

Package-scoped commands use `pnpm --filter=@sentence-bank/<name>`.

**Fresh checkout / web session:** run `pnpm install` then build the shared types once
(`pnpm --filter=@sentence-bank/types build`) — middleware and client resolve `@sentence-bank/types`
to its `dist/` output, so tests and typecheck fail until it exists. `pnpm typecheck` builds types
itself; `pnpm test` does not.

**Tests need no database.** The middleware suite uses Fastify `inject` + JSON-schema validation, so
`pnpm test` runs without Postgres. A handful of endpoint tests intentionally exercise a valid payload
and assert only that it isn't rejected (status ≠ 400); without a DB these log a connection error but
still pass. The two suites that require a live DB are gated behind `RUN_DB_TESTS=1`.

## Conventions

- **Lint and format** are oxlint (`.oxlintrc.json`) and oxfmt (`.oxfmtrc.json`), both run from
  the repo root (`pnpm lint:fix`, `pnpm format`); the pre-commit hook runs both on staged files.
  The oxlint config is a port of the old `@emilyeserven/eslint-config` ESLint setup: formatting
  (indent, quotes, import order, Tailwind class order) is oxfmt's job now, and the TanStack
  Query/Router and better-tailwindcss ESLint plugins still run through oxlint's `jsPlugins`. The
  `crypto.randomUUID` ban is a repo-local plugin, `scripts/oxlint/triptap-plugin.js`
  (`triptap/no-random-uuid`). Not ported, because oxlint lacks them: `import/no-relative-packages`,
  `import/no-unresolved`/`named`/`export`, `no-undef` (TypeScript covers these), and
  `react/no-children-prop`'s `allowFunctions` option (no code needs it today). Disable comments
  may use either `oxlint-disable` or `eslint-disable`.
- **Conventional Commits** are enforced by commitlint (commit-msg hook) and the `pr-title` workflow.
  Valid types: `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`,
  `revert`. release-please derives `CHANGELOG.md` and version bumps from them.
  - **The PR title itself must be a valid Conventional Commit** (e.g. `feat(client): add resource
    thumbnails`), not a prose sentence like "Add resource thumbnails" — the `pr-title` workflow
    (`amannn/action-semantic-pull-request`) lints the **title**, which fails independently of the
    commit messages. When a PR is opened (or auto-titled by a tool), set/rename the title to
    `<type>(optional-scope): <summary>` before relying on the check. Squash-merge titles inherit the
    PR title, so a bad title also pollutes `main`'s history and the changelog.
- **Git hooks** (Husky): pre-commit runs `lint-staged`; commit-msg runs commitlint.
- **Path alias:** the middleware uses `@/*` → `src/*` (resolved at build time by `tsc-alias`).
- **`.fallowrc.json` — two knobs that are easy to confuse.** `duplicates.threshold` is *not*
  detection sensitivity: it is the **maximum allowed duplication percentage**, a pass/fail gate
  (currently `5`, against a measured 4.27%). What decides whether a given block is *reported* as a
  clone is `duplicates.mode` + `minTokens` + `minLines`, all pinned explicitly. Changing `threshold`
  moves no counter, which is why a PR that removed 445 lines of real duplication once appeared to
  change nothing.
- **`fallow --fail-on-issues` currently cannot fail the `audit` workflow.** It is piped through
  `tee`, so the step's exit status is `tee`'s. Turning that honest (`set -o pipefail`) would make
  the job red immediately — fallow exits non-zero on the standing dead-code/duplication/health
  counts — so it stays as-is until those reach zero. Treat the audit output as advisory and compare
  it against a `main` worktree by hand (symlinking `node_modules` at the root **and** per package,
  or the baseline reports phantom unused dependencies).

## Generated files (do not edit)

- `packages/client/src/routeTree.gen.ts` — regenerate with `pnpm --filter=@sentence-bank/client routeTree`
  (also auto-regenerated by the Vite plugin during `dev`/`build`).
- `packages/middleware/drizzle/**` — versioned SQL migrations + `meta/_journal.json`. Regenerate with
  `pnpm db:generate` after a schema change; commit them. Never hand-edit the journal.
- `pnpm-lock.yaml` — only `pnpm install` should modify it.

## Database migrations

Schema changes are **versioned**, not pushed. Edit `packages/middleware/src/db/schema.ts`, run
`pnpm db:generate` to emit a new `drizzle/NNNN_*.sql`, and commit it. Migrations are applied by the
gateway on boot via `packages/middleware/src/db/migrate.ts` (drizzle-orm's `migrate()`), which waits
for Postgres with backoff and **exits non-zero if a migration fails** — so the container restarts and
retries rather than serving against an un-migrated database. `drizzle-kit` is a dev-only dependency;
it is not needed at runtime.

## Deployment

The **gateway pattern** uses `packages/gateway` as the single production entrypoint: a Fastify
server that spawns the middleware as a child process, proxies `/api/*` to it, serves the client's
static build, applies versioned migrations on boot (failing hard so the container restarts on error),
and respawns the middleware with backoff. The root `Dockerfile` builds everything for production.
Deploy via Coolify using only `DATABASE_URL` (see `README.md`). To serve under a sub-path (e.g.
`https://host/triptap/` behind Traefik, prefix not stripped), set `BASE_URL`: it is a Docker build arg
(Vite bakes it into the client; the router's `basepath` is `import.meta.env.BASE_URL`) **and** a
runtime env var (the gateway strips the prefix in `rewriteUrl`, see `packages/gateway/base-path.js`,
and forwards it as `X-Forwarded-Prefix` for Swagger's `servers` and LLM links). Client code builds
every non-router URL with `withBasePath` (`client/src/lib/base-path.ts`) or the API `BASE` in
`lib/api/request.ts` — never a literal `"/api"`.

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `DATABASE_URL` | middleware / gateway | PostgreSQL connection string |
| `BASE_URL` | client build + gateway | Sub-path to serve under (e.g. `/triptap`); unset or `/` = the root. A Docker build arg **and** a runtime env var — rebuild after changing it. |
| `POSTGRES_USER` | docker-compose | DB user (default: `postgres`) |
| `POSTGRES_PASSWORD` | docker-compose | DB password (default: `password`) |
| `POSTGRES_DB` | docker-compose | DB name (default: `sentence_bank`) |
| `POSTGRES_HOST_PORT` | docker-compose | Host port mapped to the db container's 5432 (default: `5432`). Override to avoid host port collisions on a shared host. |
| `GATEWAY_HOST_PORT` | docker-compose | Host port mapped to the gateway's 3000 (default: `3000`). |
| `OCR_SERVICE_URL` | middleware | Self-hosted OCR backend base URL (`ocr-service/`) for the Capture feature, e.g. `http://192.168.1.50:8422`. |
| `OCR_SPACE_API_KEY` | middleware | OCR.space cloud backend key (free tier). Overridden by the Settings-page value stored in the DB. Optional: `OCR_SPACE_ENGINE`, `OCR_SPACE_LANGUAGE`, `OCR_SPACE_URL`. |
| `GOOGLE_VISION_API_KEY` | middleware | Google Cloud Vision backend API key. Overridden by the Settings-page value stored in the DB. Optional: `GOOGLE_VISION_URL`. |
| `OCR_PROVIDERS` | middleware | Comma-separated OCR backend order/selection (`self-hosted`, `ocr-space`, `google-vision`). Unset → all configured backends, self-hosted first. |
| `BOOKMARKS_API_URL` | middleware | Base URL of the external bookmarks tag/taxonomy API borrowed to tag sentences. Overridden by the Settings-page value stored in the DB; unset falls back to a built-in default. Must be reachable from the middleware (e.g. same Tailnet). |
| `HANDWRITING_API_URL` | middleware | Optional override for the handwriting-recognition base URL (default `https://inputtools.google.com`; the service POSTs to `/request?itc=ja-t-i0-handwrit`). Backs the draw-a-character pad on the dictionary lookup. No auth; **undocumented/unofficial**, so the response is parsed defensively and an unknown shape degrades to "no candidates". |
| `TATOEBA_API_URL` | middleware | Optional override for the Tatoeba base URL (default `https://tatoeba.org`; the service calls its `/en/api_v0/search` endpoint, the only one that returns furigana transcriptions). Backs "Find examples" when adding a My Sentence from a drill mistake. No auth. |
| `RENSHUU_API_KEY` | middleware | The learner's renshuu.org API key, backing the "Renshuu" tab of "Find examples" on a drill mistake (`/api/renshuu/search`). The Settings-page value (masked, DB-stored) overrides this; both optional. Unset → 503. |
| `RENSHUU_API_URL` | middleware | Optional override for the Renshuu API base URL (default `https://api.renshuu.org`; the service calls `/v1/reibun/search` with a Bearer token). |
| `HERMES_API_URL` / `HERMES_API_KEY` / `HERMES_MODEL` | middleware | Optional Hermes Agent API server (base URL, its `API_SERVER_KEY`, and the `model` sent, default `hermes-agent`) behind "Run with Hermes" on a tutor lesson's notes import. The Settings-page values (DB, key masked) override these. Unset → 503 from `/api/hermes/complete` and the button is hidden. |
| `S3_ENDPOINT` | middleware | S3-compatible (Garage) endpoint storing audio/image from Migaku `.apkg` imports. Unset → the Migaku import feature returns 503. |
| `S3_ACCESS_KEY_ID` / `S3_SECRET_ACCESS_KEY` | middleware | Credentials for the media bucket. Scope the key to TripTap's own bucket. |
| `S3_BUCKET` | middleware | Dedicated media bucket (e.g. `triptap-media`); the reconciliation sweep deletes anything unreferenced in it, so it must be TripTap-only. |
| `S3_REGION` | middleware | S3 region label (default `garage`). |
| `S3_FORCE_PATH_STYLE` | middleware | Path-style addressing (default `true`; required for Garage). |

The bookmarks integration borrows vocabularies from the external app across **four independent
channels** — Vocabulary, Grammar, General, and Textbooks & Worksheets (the `resource` channel)
(`SentenceTermCategory`), each with its own configured source stored under `bookmarks.source` /
`bookmarks.grammarSource` / `bookmarks.generalSource` / `bookmarks.resourceSource`
(`services/settings.ts`). A source is a parent tag (its children are the choices) or a taxonomy (its
terms are the choices); a taxonomy source may optionally **drill into one parent term** (`termId`/
`termLabel`), so only that term's children are offered and new terms nest under it. Sentences store the
picked terms as `SentenceTermRef[]` in a `jsonb` column, each stamped with its `category` (older rows
without one default to Vocabulary — no migration needed). The middleware proxies all host calls under
`/api/bookmarks/*`: `GET /vocabulary?category=…` resolves a channel's choices, and
`POST /api/bookmarks/terms` creates a new term/tag in the bookmarks app under the channel's source
(`createVocabularyTerm` in `services/bookmarks/index.ts`). `BookmarksNotConfigured` → 503,
`BookmarksUnavailable` → 502. The Settings UI is `BookmarksTagsCard`; the sentence-form pickers are
`TermPicker` (one per channel). The separate free-text `tags` string field is unrelated.

The Capture feature tries the configured OCR backends in order with automatic fallback; `/api/ocr`
returns 503 only when **none** are configured. The pluggable seam is `runOcr()` in
`packages/middleware/src/services/ocr/` (one file per provider + an orchestrator `index.ts`), which
per request resolves an `OcrConfig` by merging the DB-stored cloud keys (Settings page, via
`services/settings.ts` + the `settings` table) over the env vars. The Settings UI lives at
`packages/client/src/routes/settings.tsx` (`OcrKeysCard`), backed by `/api/settings/ocr` — the GET
returns only masked hints, never raw secrets.

See `packages/middleware/.env.example`.
