# TripTap API: every route

Generated from the OpenAPI document by `pnpm --filter=@sentence-bank/middleware skill:endpoints`; do not edit by hand.

This is an index, not the contract. Before calling a route you have not used yet, read its `description`, parameters and body schema in the live spec (`GET $TRIPTAP_BASE/docs/json`, under `paths["<path>"].<method>`): that is where the write rules and error meanings are.

## activity

Daily activity feed derived from learner XP

- `GET /api/activity` — Daily activity feed

## ai-lessons

AI Lesson import & viewing

- `GET /api/ai-lessons` — List AI lessons (summaries)
- `GET /api/ai-lesson-content` — All AI-lesson content, flattened
- `GET /api/ai-lessons/{slug}` — One AI lesson, with all its content
- `POST /api/ai-lessons/import` — Import an AI lesson from JSON
- `PATCH /api/ai-lesson-vocab/{id}` — Update an AI-lesson vocab item's Renshuu note or star
- `PATCH /api/ai-lesson-grammar/{id}` — Set the Grammar tags on an AI-lesson grammar pattern
- `PATCH /api/ai-lesson-source-sentences/{id}` — Set the Grammar tags on an AI-lesson source sentence
- `PATCH /api/ai-lesson-culture/{id}` — Set the culture topics on an AI-lesson culture card
- `DELETE /api/ai-lessons/{id}` — Delete an AI lesson

## answer-sheets

Filled-in attempts at a question sheet, with corrections

- `GET /api/answer-sheets` — List attempts (answer sheets)
- `POST /api/answer-sheets` — Start an attempt at an exercise
- `GET /api/answer-sheets/{id}` — One attempt (answer sheet)
- `PATCH /api/answer-sheets/{id}` — Update an attempt (partial)
- `DELETE /api/answer-sheets/{id}` — Delete an attempt

## bookmarks

Proxy to the external Bookmarks app: tag/taxonomy lookups, and the reading-state routes (`/api/bookmarks/{id}/reading`, `…/sections`, `…/progress/{property}`, `…/choices/{property}`) that are the only safe way to record reading progress. Never write to the Bookmarks app directly.

- `GET /api/bookmarks/tags` — List bookmarks-app tags
- `GET /api/bookmarks/taxonomies` — List bookmarks-app taxonomies
- `GET /api/bookmarks/taxonomies/{id}/terms` — List a taxonomy's terms
- `GET /api/bookmarks/vocabulary` — A tag channel's choices
- `GET /api/bookmarks/records` — Bookmarks in a channel's source
- `GET /api/bookmarks/resources` — The Library
- `GET /api/bookmarks/by-tag/{tagId}` — Bookmarks with a tag
- `GET /api/bookmarks/sections` — Every bookmark section
- `GET /api/bookmarks/sections-by-tag/{tagId}` — Bookmark sections with a tag
- `GET /api/bookmarks/{bookmarkId}/images/{imageId}` — A bookmark image (binary)
- `GET /api/bookmarks/{bookmarkId}/screenshot` — A bookmark's screenshot (binary)
- `GET /api/bookmarks/records/{id}` — One bookmark with its sections
- `POST /api/bookmarks/terms` — Create a term in the bookmarks app
- `GET /api/bookmarks/{id}/reading` — A bookmark's sections, next unread section, progress and Content Status
- `PATCH /api/bookmarks/{id}/sections/{sectionId}` — Mark one section done/undone (a chapter cascades to its parts)
- `PATCH /api/bookmarks/{id}/sections` — Mark several sections done: { ids } or { upTo }
- `PUT /api/bookmarks/{id}/progress/{property}` — Set one progress value
- `PUT /api/bookmarks/{id}/choices/{property}` — Set one choices value (e.g. content-status), by option label or slug

## captures

OCR captures and their created items

- `GET /api/captures` — List captures
- `POST /api/captures` — Save a capture
- `GET /api/captures/{id}` — One capture
- `PATCH /api/captures/{id}` — Update a capture (partial)
- `DELETE /api/captures/{id}` — Delete a capture
- `GET /api/captures/{id}/sentences` — Sentences mined from a capture
- `PUT /api/captures/{id}/sentences/order` — Reorder a capture's sentences
- `GET /api/captures/{id}/vocab` — Vocab mined from a capture
- `GET /api/captures/{id}/image` — A capture's image (binary)

## chunk-cards

Correction triage — single-chunk collocation cards

- `GET /api/chunk-cards` — List phrase cards
- `POST /api/chunk-cards` — Create a phrase card
- `GET /api/chunk-cards/{id}` — One phrase card
- `PATCH /api/chunk-cards/{id}` — Update a phrase card (partial)
- `DELETE /api/chunk-cards/{id}` — Delete a phrase card

## corrections

Correction triage — capture, triage, and the derived error log

- `GET /api/corrections` — List corrections
- `POST /api/corrections` — Create a correction
- `GET /api/corrections/log` — The mistake log
- `GET /api/corrections/grammar-stats` — How often a grammar point was broken
- `GET /api/corrections/importable` — Pairs available to import
- `POST /api/corrections/import` — Import pairs as corrections
- `GET /api/corrections/{id}` — One correction
- `PATCH /api/corrections/{id}` — Update a correction (partial)
- `DELETE /api/corrections/{id}` — Delete a correction
- `POST /api/corrections/{id}/triage` — Triage a correction

## culture-notes

User-authored culture notes (bilingual, topic-tagged)

- `GET /api/culture-notes` — List culture notes
- `POST /api/culture-notes` — Create a culture note
- `GET /api/culture-notes/{id}` — One culture note
- `PATCH /api/culture-notes/{id}` — Update a culture note (partial)
- `DELETE /api/culture-notes/{id}` — Delete a culture note

## culture-topics

The flat app-internal topic taxonomy culture content is filed under

- `GET /api/culture-topics` — List culture topics
- `POST /api/culture-topics` — Create a culture topic
- `GET /api/culture-topics/{id}` — One culture topic
- `PATCH /api/culture-topics/{id}` — Rename a culture topic
- `DELETE /api/culture-topics/{id}` — Delete a culture topic

## dialogues

Multi-speaker scripts rendered as chat transcripts

- `GET /api/dialogues` — List dialogues
- `POST /api/dialogues` — Create a dialogue
- `GET /api/dialogues/{id}` — One dialogue
- `PATCH /api/dialogues/{id}` — Update a dialogue (partial)
- `DELETE /api/dialogues/{id}` — Delete a dialogue

## dictionary

Japanese dictionary lookup proxy (Jisho / Jotoba)

- `GET /api/dictionary/search` — Look a word up in the dictionary

## discovery

i+1 sentence discovery: example sentences the learner can almost fully read, with what is new in each (read-only: present its sentences, never add your own), and the learner's easy / i+1 / hard ratings that tune it.

- `GET /api/discovery/i-plus-one` — Find i+1 example sentences for a word or grammar point, with what's new in each
- `GET /api/study/feedback` — Recent sentence ratings, newest first
- `POST /api/study/feedback` — Rate a sentence easy / i+1 / hard, updating the learner's mastery

## drill-reason-categories

Drill Buddy — the reusable mistake-reason taxonomy

- `GET /api/drill-reason-categories` — List drill mistake reason categories
- `POST /api/drill-reason-categories` — Create a reason category
- `GET /api/drill-reason-categories/{id}` — One reason category
- `PATCH /api/drill-reason-categories/{id}` — Update a reason category (partial)
- `DELETE /api/drill-reason-categories/{id}` — Delete a reason category

## drill-sessions

Drill Buddy — logged mistakes and reflections from drilling

- `GET /api/drill-sessions` — List drill sessions
- `POST /api/drill-sessions` — Create a drill session
- `GET /api/drill-sessions/{id}` — One drill session
- `PATCH /api/drill-sessions/{id}` — Update a drill session (partial)
- `DELETE /api/drill-sessions/{id}` — Delete a drill session

## grammar-analysis

Deterministic grammar-pattern parser; returns only vetted grammar points. Read-only: explain its output, never add to it.

- `GET /api/grammar/analyze-sentence` — Find the learner's vetted grammar points in a sentence (query-string form)
- `POST /api/grammar/analyze-sentence` — Find the learner's vetted grammar points in a sentence (JSON-body form, for long sentences)
- `GET /api/grammar/rules` — Every analyzer rule, with the settled grammar points linked to it
- `GET /api/grammar/rule-links/suggestions` — Proposed analyzer rule for each settled grammar point (proposals only)

## grammar-notes

Rich notes on grammar usages, linking sentences, resources, and related grammar

- `GET /api/grammar-notes` — List grammar notes
- `POST /api/grammar-notes` — Create a grammar note
- `GET /api/grammar-notes/by-tag/{tagId}` — The grammar note for a tag
- `GET /api/grammar-notes/{id}` — One grammar note
- `PATCH /api/grammar-notes/{id}` — Update a grammar note (partial)
- `DELETE /api/grammar-notes/{id}` — Delete a grammar note

## grammar-points

The master grammar type — learner notes and AI-lesson patterns in one store, plus the condensing pass

- `GET /api/grammar-points` — List or search grammar points, optionally by status
- `POST /api/grammar-points` — Create a grammar point
- `GET /api/grammar-points/condense/export` — Export new points and their settled neighbours for the condensing pass
- `POST /api/grammar-points/condense/apply` — Apply condensing decisions (merge / keep / drop new points)
- `GET /api/grammar-points/{id}` — One grammar point
- `PATCH /api/grammar-points/{id}` — Edit a grammar point (partial)

## handwriting

Handwriting character-recognition proxy for dictionary lookup

- `POST /api/handwriting/recognize` — Recognize a hand-drawn character

## health

Service health

- `GET /healthz` — Health check

## hermes

Run prompts through the learner's optional Hermes Agent gateway

- `POST /api/hermes/complete` — Run a prompt through the Hermes gateway

## kanji

Per-character view of the learner's corpus, derived on read

- `GET /api/kanji` — List kanji in the corpus
- `GET /api/kanji/{char}` — One kanji and where it appears
- `PUT /api/kanji/{char}/status` — Mark a kanji new, learning or known

## lessons

Tutoring lessons — date, tutor, listening/word notes, answer sheets

- `GET /api/lessons` — List tutor lessons
- `POST /api/lessons` — Record a tutor lesson
- `GET /api/lessons/{id}` — One tutor lesson
- `PATCH /api/lessons/{id}` — Update a tutor lesson (partial)
- `DELETE /api/lessons/{id}` — Delete a tutor lesson
- `POST /api/lessons/{id}/import` — Import structured data from a lesson's notes

## listening-sessions

Listen and Shadow sessions — video + timestamped notes

- `GET /api/listening-sessions` — List listening sessions
- `POST /api/listening-sessions` — Create a listening session
- `GET /api/listening-sessions/{id}` — One listening session
- `PATCH /api/listening-sessions/{id}` — Update a listening session (partial)
- `DELETE /api/listening-sessions/{id}` — Delete a listening session

## migaku-import

Import Migaku/Anki .apkg decks as sentences & vocab (with media)

- `GET /api/migaku-imports` — List Migaku/Anki imports
- `POST /api/migaku-imports` — Upload an .apkg deck
- `GET /api/migaku-imports/{id}` — One import with its candidates
- `DELETE /api/migaku-imports/{id}` — Discard an import
- `GET /api/migaku-imports/{id}/candidates/{candidateId}/audio` — Preview a candidate's audio (binary)
- `GET /api/migaku-imports/{id}/candidates/{candidateId}/image` — Preview a candidate's image (binary)
- `POST /api/migaku-imports/{id}/commit` — Commit a reviewed import
- `POST /api/migaku-imports/reconcile` — Sweep orphaned media
- `DELETE /api/migaku-imports/{id}/cards` — Delete an import's deck from the bank

## ocr

Image text extraction (OCR)

- `POST /api/ocr` — Recognize text in an image

## parse-templates

Saved capture-parsing templates

- `GET /api/parse-templates` — List parse templates
- `POST /api/parse-templates` — Save a parse template
- `DELETE /api/parse-templates/{id}` — Delete a parse template

## question-sheets

Reusable templates of textbook/worksheet questions

- `GET /api/question-sheets` — List exercises (question sheets)
- `POST /api/question-sheets` — Create an exercise (question sheet)
- `GET /api/question-sheets/{id}` — One exercise (question sheet)
- `PATCH /api/question-sheets/{id}` — Update an exercise (partial)
- `DELETE /api/question-sheets/{id}` — Delete an exercise

## reading-sessions

Reading sessions — passage translation, corrections, word notes

- `GET /api/reading-sessions` — List reading sessions
- `POST /api/reading-sessions` — Create a reading session
- `GET /api/reading-sessions/{id}` — One reading session
- `PATCH /api/reading-sessions/{id}` — Update a reading session (partial)
- `DELETE /api/reading-sessions/{id}` — Delete a reading session

## renshuu

Renshuu example-sentence lookup proxy

- `GET /api/renshuu/search` — Find example sentences on Renshuu
- `GET /api/renshuu/grammar/search` — Find grammar entries on Renshuu (to link a grammar point)

## rule-groups

Correction triage — minimal-contrast-pair rule groups

- `GET /api/rule-groups` — List contrast sets
- `POST /api/rule-groups` — Create a contrast set
- `GET /api/rule-groups/{id}` — One contrast set
- `PATCH /api/rule-groups/{id}` — Update a contrast set (partial)
- `DELETE /api/rule-groups/{id}` — Delete a contrast set

## rule-tags

Correction triage — the global rule-error taxonomy

- `GET /api/rule-tags` — List mistake patterns
- `PUT /api/rule-tags` — Create or update a mistake pattern
- `GET /api/rule-tags/{key}` — One mistake pattern

## sentence-lists

Named collections of shadowing-candidate sentences

- `GET /api/sentence-lists` — List sentence lists
- `POST /api/sentence-lists` — Create a sentence list
- `GET /api/sentence-lists/{id}` — One sentence list
- `PATCH /api/sentence-lists/{id}` — Update a sentence list (partial)
- `DELETE /api/sentence-lists/{id}` — Delete a sentence list

## sentences

Sentence bank endpoints

- `GET /api/sentences` — List sentences
- `POST /api/sentences` — Create a sentence
- `GET /api/sentences/{id}` — One sentence
- `PATCH /api/sentences/{id}` — Update a sentence (partial)
- `DELETE /api/sentences/{id}` — Delete a sentence
- `GET /api/sentences/{id}/audio` — A sentence's audio clip (binary)
- `GET /api/sentences/{id}/image` — A sentence's image (binary)
- `POST /api/sentences/{id}/image` — Upload a context screenshot for a sentence
- `DELETE /api/sentences/{id}/image` — Remove a sentence's screenshot
- `POST /api/sentences/bulk` — Create many sentences
- `POST /api/sentences/import` — Import a pasted sentence breakdown as a practice card
- `POST /api/sentences/furigana/backfill` — Generate furigana for every sentence missing it
- `POST /api/sentences/{id}/furigana` — Regenerate one sentence's furigana
- `GET /api/sentences/{id}/vocab` — The vocab items linked to a sentence
- `PUT /api/sentences/{id}/vocab` — Replace the vocab linked to a sentence

## settings

Server-side settings (e.g. cloud OCR credentials)

- `GET /api/settings/study` — The study API settings (public base URL)
- `PATCH /api/settings/study` — Update the study API settings
- `GET /api/settings/ocr` — Read the OCR settings
- `PATCH /api/settings/ocr` — Update the OCR settings
- `GET /api/settings/bookmarks` — Read the bookmarks-app settings
- `PATCH /api/settings/bookmarks` — Update the bookmarks-app settings
- `GET /api/settings/renshuu` — Read the Renshuu settings
- `PATCH /api/settings/renshuu` — Update the Renshuu settings
- `GET /api/settings/hermes` — Read the Hermes gateway settings
- `PATCH /api/settings/hermes` — Update the Hermes gateway settings
- `GET /api/settings/profile` — Read the learner profile settings
- `PATCH /api/settings/profile` — Update the learner profile settings
- `GET /api/settings/start` — Read the Today page settings
- `PATCH /api/settings/start` — Update the Today page settings
- `GET /api/settings/attention` — Read the Inbox settings
- `PATCH /api/settings/attention` — Update the Inbox settings
- `GET /api/settings/xp` — Read the XP rate settings
- `PATCH /api/settings/xp` — Update the XP rate settings
- `GET /api/settings/media` — Object storage status
- `POST /api/settings/media/test` — Test the object storage connection
- `GET /api/settings/dictionary` — Read the dictionary settings
- `PATCH /api/settings/dictionary` — Update the dictionary settings

## shadowing-sessions

Shadowing practice sessions — looped video segments + notes

- `GET /api/shadowing-sessions` — List shadowing sessions
- `POST /api/shadowing-sessions` — Create a shadowing session
- `GET /api/shadowing-sessions/captions` — Draft segments from YouTube captions
- `GET /api/shadowing-sessions/{id}` — One shadowing session
- `PATCH /api/shadowing-sessions/{id}` — Update a shadowing session (partial)
- `DELETE /api/shadowing-sessions/{id}` — Delete a shadowing session
- `GET /api/shadowing-sessions/{id}/audio` — The session's audio (binary)
- `POST /api/shadowing-sessions/{id}/audio` — Upload the session's audio

## sources

Source taxonomy (books, shows, articles)

- `GET /api/sources` — List origins
- `POST /api/sources` — Create an origin
- `PATCH /api/sources/{id}` — Update an origin (partial)
- `DELETE /api/sources/{id}` — Delete an origin

## study

LLM-facing daily study options, answers, and the call log. Start with GET /api/study/daily-options.

- `GET /api/study/daily-options` — Everything an LLM needs to propose today's study: status, goals, fixed items, ranked options, paths
- `GET /api/study/items/{id}` — One item's full detail and pre-filled calls (the `followUp` action)
- `GET /api/study/go/{id}` — Short link: redirect to an item's page in TripTap
- `POST /api/study/answer` — Save an answer to any exercise slot (and optional feedback as its correction)
- `POST /api/study/daily-question/answer` — Same as POST /api/study/answer (the older Question-of-the-Day path)
- `PUT /api/study/goals` — Set the learner's goals: the whole ordered list, first is main (at most 3)
- `POST /api/study/goals/advance` — Finish the main goal: archive it and promote the first sub goal
- `POST /api/study/plan` — Commit chosen options to today's plan (the Today page's "+")
- `PATCH /api/study/plan/items/{id}` — Tick off or defer ("Not today") one item of today's plan or tasks
- `GET /api/study/sheets/{id}/slots` — An exercise's answerable slots, with the working attempt's answers
- `GET /api/study/log` — The LLM call log, newest first

## tatoeba

Tatoeba example-sentence lookup proxy

- `GET /api/tatoeba/search` — Find example sentences on Tatoeba

## terms

Cross-feature usage of a borrowed taxonomy term (tag)

- `GET /api/terms/{id}/usages` — Everything tagged with one bookmarks-app term

## themes

TripTap's own theme tags (what an item is about), beside the bookmarks channels

- `GET /api/themes` — List themes
- `POST /api/themes` — Create a theme
- `GET /api/themes/{id}` — One theme
- `PATCH /api/themes/{id}` — Update a theme (partial)
- `DELETE /api/themes/{id}` — Delete a theme

## theory-sessions

Theory study sessions — pages/word-count study earning Grammar XP

- `GET /api/theory-sessions` — List theory sessions
- `POST /api/theory-sessions` — Create a theory session
- `GET /api/theory-sessions/{id}` — One theory session
- `PATCH /api/theory-sessions/{id}` — Update a theory session (partial)
- `DELETE /api/theory-sessions/{id}` — Delete a theory session

## tutors

Tutors who run lessons

- `GET /api/tutors` — List tutors
- `POST /api/tutors` — Create a tutor
- `GET /api/tutors/{id}` — One tutor
- `PATCH /api/tutors/{id}` — Update a tutor (partial)
- `DELETE /api/tutors/{id}` — Delete a tutor

## vocab

Standalone vocabulary bank

- `GET /api/vocab` — List vocab items
- `POST /api/vocab` — Create a vocab item
- `GET /api/vocab/{id}/audio` — A vocab item's audio (binary)
- `GET /api/vocab/{id}/image` — A vocab item's image (binary)
- `POST /api/vocab/bulk` — Create several vocab items
- `GET /api/vocab/{id}/sentences` — Sentences linked to a vocab item
- `PATCH /api/vocab/{id}` — Update a vocab item (partial)
- `DELETE /api/vocab/{id}` — Delete a vocab item

## vocab-queue

The Renshuu vocabulary queue: offer, mark added, eject/restore, blocklist

- `POST /api/vocab/offer` — Offer words to the Renshuu queue
- `POST /api/vocab/mark-added` — Mark words as added to Renshuu
- `POST /api/vocab/renshuu-check` — Look words up in Renshuu
- `POST /api/vocab/{id}/eject` — Eject a word from the queue
- `POST /api/vocab/{id}/restore` — Put an ejected word back in the queue
- `POST /api/vocab/{id}/renshuu-status` — Record what Renshuu said about a word
- `GET /api/vocab-blocklist` — List blocked words
- `POST /api/vocab-blocklist` — Block a word (the learner won't study it)
- `DELETE /api/vocab-blocklist/{id}` — Unblock a word

## writing-prompts

Reusable prompts to spark a free-write

- `GET /api/writing-prompts` — List writing prompts
- `POST /api/writing-prompts` — Create a writing prompt
- `GET /api/writing-prompts/{id}` — One writing prompt
- `PATCH /api/writing-prompts/{id}` — Update a writing prompt (partial)
- `DELETE /api/writing-prompts/{id}` — Delete a writing prompt
- `POST /api/writing-prompts/bulk` — Create many writing prompts

## writings

Free-form learner writing with inline corrections

- `GET /api/writings` — List writings
- `POST /api/writings` — Create a writing
- `GET /api/writings/{id}` — One writing
- `PATCH /api/writings/{id}` — Update a writing (partial)
- `DELETE /api/writings/{id}` — Delete a writing

## xp

Experience points derived from learner activity, per learning area

- `GET /api/xp/summary` — XP summary
