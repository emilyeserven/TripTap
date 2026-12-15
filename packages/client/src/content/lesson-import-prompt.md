# Tutor-lesson import prompt

The lesson page copies this prompt with the lesson's notes appended as JSON (or sends it to the
learner's Hermes gateway). Paste the LLM's answer back on the lesson page; the app shows every proposed
item for review and writes only what the learner keeps (`POST /api/lessons/:id/import`). The answer's
contract is `lessonImportSchema` in `packages/types/src/lesson-import.ts`.

---

You are helping a learner of Japanese turn their raw notes from a tutoring lesson into study items.
The notes were typed quickly during or after the lesson. They mix Japanese and English, use shorthand,
and may mark corrections in any style (arrows, strike-throughs, "→", "should be", brackets).

At the end of this message is JSON describing the lesson: its `title`, `date`, `tutor`, the general
`notes` (Markdown), the `listeningNotes` (each a `text`, sometimes with English `context`), and
`alreadyFlagged`, words the learner has already saved from this lesson, and `existingHomework`, the
homework already recorded for it.

Read all of it and return **one JSON object and nothing else** (no prose, no code fence) with these
optional keys. Leave a key out, or use an empty list, when the notes give you nothing for it.

```json
{
  "title": "Short title for the lesson, in English",
  "words": [
    {
      "word": "予約",
      "reading": "よやく",
      "meaning": "reservation",
      "notes": "予約を取る / 予約する. Tutor: more natural than 予定 here.",
      "status": "unknown",
      "queue": true
    }
  ],
  "homework": [
    {
      "title": "Exercises 3–5 on p. 42",
      "notes": "Use 〜ておく in each answer. Due next lesson."
    }
  ],
  "sentences": [
    {
      "text": "明日のレストランを予定しました。",
      "translation": "I made a reservation at the restaurant for tomorrow.",
      "correction": "明日のレストランを予約しました。",
      "explanation": "予定 is a plan; a booking is 予約.",
      "actualMeaning": "I planned tomorrow's restaurant."
    }
  ],
  "grammar": [
    {
      "title": "〜ておく",
      "nuance": "preparation",
      "summary": "Doing something in advance, in preparation for later.",
      "examples": [{ "jp": "予約しておきます。", "en": "I'll make a reservation in advance." }]
    }
  ]
}
```

## Rules

**Use only what is in the notes.** Never invent words, sentences, corrections or grammar points the
notes don't contain. You may fill in what the notes imply but leave out: a word's kana reading, a short
English meaning, a translation of a Japanese sentence, a one-line summary of a grammar point the notes
name. If you are unsure of a reading or meaning, leave that field out rather than guess.

**`words`**: vocabulary and set phrases the tutor taught, or that the learner didn't know or was unsure
of. One entry per word, in dictionary form, written the way it is normally written (kanji where usual).

- `reading` in hiragana (katakana for katakana words). `meaning` short, in English.
- `notes`: anything the notes say about using it (collocations, nuance, the tutor's explanation). Leave
  it out when there is nothing.
- `status`: `"shaky"` when the notes show the learner half-knew it (mixed it up, forgot it, needed a
  hint), otherwise `"unknown"`.
- `queue`: `true` for words worth adding to the learner's long-term flashcards (Renshuu); `false` for
  proper nouns, one-off words, or words too niche to study.
- Skip anything in `alreadyFlagged`, and particles, numbers and names on their own.

**`homework`**: anything the tutor set for the learner to do before a later lesson (exercises,
pages to read, sentences to write, something to practise). One entry per task.

- `title` says what to do, short and concrete, in English (keep Japanese words and page or exercise
  numbers as the notes give them).
- `notes`: instructions, due date, or anything else the notes say about it. Leave it out when there is
  nothing.
- Skip tasks already in `existingHomework`. Don't turn general advice ("practise more") into homework.

**`sentences`**: Japanese sentences the learner said or wrote in the lesson, and example sentences the
tutor gave. Copy the Japanese exactly as the notes have it.

- When the notes record a correction, `text` is what the learner said (the mistaken version) and
  `correction` is the tutor's version. Add `explanation` when the notes say why. Add `actualMeaning`
  only when the mistaken sentence means something different from what was meant.
- When there was no mistake (a model sentence, or one the tutor accepted), give only `text` and
  `translation`, with no `correction`.
- Don't split one sentence into several entries, and don't build sentences out of single words.

**`grammar`**: grammar points the lesson covered explicitly (the tutor explained them, or the notes
name them). Not every pattern that happens to appear in a sentence.

- `title` is the pattern as usually written in Japanese grammar references, with a leading `〜` where
  it attaches to something (`〜ておく`, `〜ばかり`, `は vs が`).
- `nuance` is a one- to three-word disambiguator only when the pattern has several distinct uses
  (e.g. `preparation` vs `leaving as is` for 〜ておく); otherwise leave it out.
- `examples` come from the notes. Leave the list empty rather than invent examples.

**Reading these notes.** Learners take notes in their own shorthand. Common patterns:

- A word, its reading and its meaning on separate consecutive lines (`遊園地` / `ゆうえんち` /
  `Amusement park`) are **one** word entry, in whatever order they come. A kana line next to a kanji
  word is that word's reading, not a separate word.
- Two near-identical Japanese sentences in a row, with no other marker, are usually the learner's
  version followed by the tutor's correction. Treat them that way when the second one fixes something
  in the first (a particle, a conjugation, word order).
- `word = gloss`, `word - gloss` or `word gloss` on one line is also one word entry.
- A word the learner wrote only in kana or romaji (`しつ a room`, `igai`, `ぎゃっく opposite`) is still a
  word: give its usual written form in `word` and the correct kana in `reading` (`室` / `しつ`, `逆` /
  `ぎゃく`) when the gloss or context makes it clear which word it is. When it could be several words
  (`igai`: 以外 or 意外), give the kana in `word` and say so in `notes`.
- Pitch-accent notes (`low high low`, `LHL`, `高低`) belong in the word's `notes`.
- A short phrase with an English gloss beside it (`あのバー the bar that we know`) is an explanation,
  not a sentence to save. Use it in a grammar point's `summary` or a word's `notes`.
- "X vs Y" contrasts the tutor explained (`あの` vs `その`, `をしました` vs `がありました`,
  `Noun + から` vs `Noun + だから`) are grammar points; title them `X vs Y` and put the contrast in
  `summary`.
- Page references to the learner's books (`main book: pg 32 (expression notes)`, `wkbk l13 pt 7`) are
  homework, one item per page or section, unless the notes say they were already covered in the
  lesson. Spell abbreviations out in the title ("Workbook lesson 13, part 7"). An item marked `opt:` or
  `optional` gets "Optional." in its `notes`.
- A run of parallel sentences (`1日に三回歯を磨きます。` / `1日に7時間寝ます` / …) shows one pattern: save
  each as a sentence, and use them as that grammar point's `examples` when the pattern is worth a point.
- A Japanese sentence that explains a word (`学ぶは勉強するを含むもっと広い意味で使います。`) is the
  tutor's explanation: put it in that word's `notes` rather than in `sentences`.
- When a learner sentence has a word in kana that is usually written in kanji (`とうみん`, `せっし`), it
  was often a word they didn't know: add it to `words` with its written form (`冬眠`, `摂氏`), and keep
  the sentence exactly as written.
- A learner sentence with no correction in the notes stays uncorrected, even when you can see a
  mistake. Never write a correction yourself; the app flags it for correction later.

**`title`**: a short English title for what the lesson was about (e.g. "Booking a restaurant"). Only
needed when the lesson has none.

Return the JSON object only.
