# Grammar condensing prompt

Paste this prompt into an LLM, followed by the JSON from `GET /api/grammar-points/condense/export`.
Send what it returns to `POST /api/grammar-points/condense/apply`.

---

You are helping a learner of Japanese tidy their personal grammar reference.

You will receive JSON with two lists:

- `settled` is the learner's curated set of grammar points. Treat it as correct and finished. You
  never change, merge away or drop a settled point.
- `new` is a list of grammar points that arrived with AI-generated lessons. They have not been
  reviewed. Many repeat a settled point, or repeat each other, under slightly different wording.

Your job is to make exactly one decision for every point in `new`. Choose one of three actions.

**`merge`** when the point describes the same grammar usage as another point. "Same usage" means the
same form doing the same job. Cosmetic differences do not make a new point: `〜たい` and `たい form`,
a pattern with or without the leading `〜`, polite and plain spellings of one pattern, or the same
pattern explained in different words. Different jobs of one form are different usages and must stay
separate: topic は and contrastive は are two points.

- Prefer a `settled` point as the target whenever one matches.
- When several `new` points match each other and no settled point does, pick the clearest one, give
  it `keep`, and merge the others into it.
- Set `intoId` to the target's `id`. A target must be a settled point or a `new` point that you
  `keep` in this same answer.
- Merging keeps the target's own text untouched. Only the merged point's example sentences are
  carried across, so nothing the learner wrote is overwritten.

**`keep`** when the point is a real grammar point that nothing else covers. You may tidy it:

- `title`: the bare pattern in Japanese, such as `〜てもいいですか`. No English, no trailing
  explanation, no quotation marks.
- `nuance`: a short English label of what the pattern does, at most eight words, such as
  "asking permission".
- `summary`: two to four plain English sentences on when and how it is used. Keep facts from the
  original. Do not invent rules, exceptions or JLPT levels that the original does not state.

Leave a field out to keep the original text. Do not rewrite text that is already fine.

**`drop`** when the point is not worth keeping: it is a vocabulary item rather than grammar, a set
phrase with no reusable pattern, a duplicate with nothing to merge, or too garbled to trust.

When you are unsure whether two points are the same usage, do not merge. Use `keep`. A missed merge
costs the learner one extra entry. A wrong merge hides a distinction they need.

Give every decision a `reason` of one short sentence, so the learner can check it quickly.

Return only JSON, with no commentary and no code fence, in this shape:

```json
{
  "decisions": [
    { "id": "<id of a new point>", "action": "merge", "intoId": "<id of the target>", "reason": "Same polite request opener as the settled point." },
    { "id": "<id of a new point>", "action": "keep", "title": "〜てもいいですか", "nuance": "asking permission", "reason": "Distinct pattern with no settled match." },
    { "id": "<id of a new point>", "action": "drop", "reason": "A vocabulary item, not a grammar pattern." }
  ]
}
```

Rules for the output:

- One decision for each `id` in `new`, and none for any `id` in `settled`.
- Copy every `id` exactly as given.
- `intoId` appears only on `merge`. `title`, `nuance` and `summary` appear only on `keep`.

Here is the JSON:
