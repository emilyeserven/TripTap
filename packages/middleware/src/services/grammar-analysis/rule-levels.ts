import type { JlptLevel } from "@sentence-bank/types";

/**
 * The **fallback** JLPT level of each analyzer rule, for i+1 discovery's "simple grammar" baseline
 * (`simpleGrammar`, default N5): grammar at or below the baseline doesn't make a sentence less simple.
 * A grammar point's own `jlpt` (Renshuu's tag for its linked entry, or set by hand) always wins; this
 * table only covers points with none.
 *
 * There is no official JLPT grammar list, so levels follow the common study lists. The N5 entries
 * match JLPT Sensei's N5 list (https://jlptsensei.com/jlpt-n5-grammar-list/); the rest are the usual
 * placements and only matter for a baseline above N5. A rule missing here has no level, so no level
 * baseline covers it (name it in `simpleGrammar` instead).
 */
export const RULE_JLPT: Readonly<Record<string, JlptLevel>> = {
  // N5
  "te-iru": "N5",
  "te-kudasai": "N5",
  "tai": "N5",
  "ta-koto-ga-aru": "N5",
  "te-kara": "N5",
  "te-mo-ii": "N5",
  "te-wa-ikenai": "N5",
  "mae-ni": "N5",
  "kara-reason": "N5",
  "node": "N5",
  "deshou": "N5",
  "hou-ga-ii": "N5",
  "tsumori": "N5",
  "sugiru": "N5",
  "tari-tari": "N5",
  "masu": "N5",
  // N4
  "nakereba-naranai": "N4",
  "koto-ga-dekiru": "N4",
  "nagara": "N4",
  "te-shimau": "N4",
  "te-oku": "N4",
  "te-miru": "N4",
  "te-ageru": "N4",
  "te-kureru": "N4",
  "te-morau": "N4",
  "te-mo": "N4",
  "tara": "N4",
  "ba-conditional": "N4",
  "kamoshirenai": "N4",
  "yasui-nikui": "N4",
  "hazu": "N4",
  "you-ni-naru": "N4",
  "you-ni-suru": "N4",
  "rashii": "N4",
  "to-iu": "N4",
  "ta-bakari": "N4",
  "tokoro-da": "N4",
  "koto-ni-suru": "N4",
  "koto-ni-naru": "N4",
  "zu-ni": "N4",
  "causative": "N4",
  "hajimeru": "N4",
  "owaru": "N4",
  "tsuzukeru": "N4",
  "volitional": "N4",
  "you-to-omou": "N4",
  "ta-ato-de": "N4",
  // N3
  "ba-hodo": "N3",
  "uchi-ni": "N3",
  "tabi-ni": "N3",
  "sei-de": "N3",
  "okage-de": "N3",
  "wake-da": "N3",
  "wake-dewa-nai": "N3",
  "hazu-ga-nai": "N3",
  "ni-yoru-to": "N3",
  "sae": "N3",
  "beki": "N3",
  "ni-tsuite": "N3",
  "toshite": "N3",
  // N2
  "ni-mo-kakawarazu": "N2",
  "ta-kiri": "N2",
};
