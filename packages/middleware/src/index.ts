import "dotenv/config";
import { buildApp } from "@/app";
import { maybeSeed, maybeSeedAiLessons } from "@/db/seed";
import { warmTokenizer } from "@/services/nlp/tokenize";

const port = Number(process.env.PORT ?? 3001);
const host = process.env.HOST ?? "0.0.0.0";

const app = await buildApp();

// Load the ~1–2 s tokenizer dictionary now so the first furigana/grammar request doesn't pay for it.
warmTokenizer();

try {
  await maybeSeed();
  await maybeSeedAiLessons();
} catch (err) {
  app.log.warn(
    {
      err,
    },
    "Seed skipped (database not ready?)",
  );
}

try {
  await app.listen({
    port,
    host,
  });
  app.log.info(`sentence-bank API ready on http://${host}:${port} (docs at /docs)`);
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
