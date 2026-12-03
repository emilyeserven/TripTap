import type { AnalyzedPos, AnalyzedToken, ConjForm } from "@sentence-bank/types";

import KuroshiroImport from "kuroshiro";
import KuromojiAnalyzerImport from "kuroshiro-analyzer-kuromoji";

/**
 * The one morphological analyzer the middleware loads.
 *
 * kuromoji (IPADIC) is a pure-JS port of the Kuromoji analyzer. Its dictionary takes a second or two
 * to load, so a single instance is shared by furigana generation (through kuroshiro) and grammar
 * analysis (through {@link tokenize}). Everything outside this file sees {@link AnalyzedToken}, never
 * IPADIC's raw tags, so swapping the dictionary later (e.g. UniDic via lindera-wasm) means changing
 * only the mapping below.
 */

// CJS→ESM interop is inconsistent across these two packages: kuroshiro's real class hides under
// `.default`, the analyzer's does not. Unwrap defensively.
const Kuroshiro = (KuroshiroImport as unknown as { default?: typeof KuroshiroImport }).default
  ?? KuroshiroImport;
const KuromojiAnalyzer
  = (KuromojiAnalyzerImport as unknown as { default?: typeof KuromojiAnalyzerImport }).default
    ?? KuromojiAnalyzerImport;

type KuroshiroInstance = InstanceType<typeof Kuroshiro>;

/** The raw token shape `kuroshiro-analyzer-kuromoji`'s `parse()` resolves to. */
export interface RawKuromojiToken {
  surface_form: string;
  pos: string;
  pos_detail_1: string;
  pos_detail_2?: string;
  pos_detail_3?: string;
  conjugated_type: string;
  conjugated_form: string;
  basic_form: string;
  reading?: string;
  pronunciation?: string;
}

interface Analyzer {
  parse(text: string): Promise<RawKuromojiToken[]>;
}

interface Nlp {
  kuroshiro: KuroshiroInstance;
  analyzer: Analyzer;
}

let ready: Promise<Nlp> | null = null;

/** Lazily initialize the shared analyzer (loads the dictionary once); `kuroshiro.init` inits it. */
function getNlp(): Promise<Nlp> {
  if (!ready) {
    ready = (async () => {
      const analyzer = new KuromojiAnalyzer();
      const kuroshiro = new Kuroshiro();
      await kuroshiro.init(analyzer);
      return {
        kuroshiro,
        analyzer: analyzer as unknown as Analyzer,
      };
    })();
    // A failed load must not poison every later call; let the next caller retry.
    ready.catch(() => {
      ready = null;
    });
  }
  return ready;
}

/** The shared kuroshiro instance, for furigana generation. */
export async function getKuroshiro(): Promise<KuroshiroInstance> {
  return (await getNlp()).kuroshiro;
}

/**
 * Start loading the dictionary now rather than on the first request. Called at middleware start;
 * failures are swallowed here (the first real call will retry and surface them).
 */
export function warmTokenizer(): void {
  getNlp().catch(() => undefined);
}

/** Name of the tokenizer + dictionary, reported in analysis results. */
export const TOKENIZER_NAME = "kuromoji-ipadic";

/** NFKC folds full-width ASCII and half-width kana so rules see one spelling of each. */
export function normalizeText(text: string): string {
  return text.normalize("NFKC").trim();
}

const POS_MAP: Record<string, AnalyzedPos> = {
  名詞: "noun",
  動詞: "verb",
  形容詞: "adjective",
  副詞: "adverb",
  助詞: "particle",
  助動詞: "auxiliary",
  接続詞: "conjunction",
  接頭詞: "prefix",
  感動詞: "interjection",
  記号: "symbol",
  連体詞: "other",
  フィラー: "other",
};

function mapPos(raw: RawKuromojiToken): AnalyzedPos {
  if (raw.pos === "名詞") {
    if (raw.pos_detail_1 === "代名詞") return "pronoun";
    if (raw.pos_detail_1 === "形容動詞語幹") return "adjectival-noun";
  }
  return POS_MAP[raw.pos] ?? "other";
}

/** Map IPADIC's 活用形 to the normalized {@link ConjForm}. */
export function mapConjForm(raw: string): ConjForm {
  if (!raw || raw === "*") return "none";
  if (raw.startsWith("基本形")) return "plain";
  if (raw.startsWith("連用")) return "continuative";
  if (raw.startsWith("未然")) return "irrealis";
  if (raw.startsWith("仮定縮約")) return "contracted";
  if (raw.startsWith("仮定")) return "conditional";
  if (raw.startsWith("命令")) return "imperative";
  if (raw.startsWith("体言接続")) return "attributive";
  return "none";
}

function orNull(value: string | undefined): string | null {
  return value && value !== "*" ? value : null;
}

/** Convert raw analyzer output for `text` into {@link AnalyzedToken}s with character offsets. */
export function toAnalyzedTokens(raw: RawKuromojiToken[]): AnalyzedToken[] {
  let offset = 0;
  return raw.map((t) => {
    const start = offset;
    offset += t.surface_form.length;
    return {
      surface: t.surface_form,
      lemma: orNull(t.basic_form) ?? t.surface_form,
      reading: orNull(t.reading),
      pos: mapPos(t),
      posDetail: orNull(t.pos_detail_1),
      conjType: orNull(t.conjugated_type),
      conjForm: mapConjForm(t.conjugated_form),
      start,
      end: offset,
    };
  });
}

/** Tokenize already-normalized text. Throws if the dictionary fails to load. */
export async function tokenize(text: string): Promise<AnalyzedToken[]> {
  if (!text) return [];
  const {
    analyzer,
  } = await getNlp();
  return toAnalyzedTokens(await analyzer.parse(text));
}
