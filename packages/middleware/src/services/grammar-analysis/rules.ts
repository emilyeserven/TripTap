import type { GrammarRule, TokenTest } from "@/services/grammar-analysis/dsl";

/**
 * Phase-1 rules: common N5–N4 points whose form alone identifies them, so no sense scoring is needed.
 * Polysemous forms (は/が, 〜られる, 〜ている's aspects, 〜のだ, 〜そう) arrive with the phase-2 sense
 * scorer; `te-iru` is matched here as one point and split into senses there.
 *
 * Each rule's `slug` is what a vetted `grammar_points` row links to. A rule with no vetted point
 * behind it still runs, but only ever surfaces as an `unrecognized` span.
 *
 * Token shapes are kuromoji/IPADIC's as normalized by `services/nlp/tokenize.ts`; the gold tests in
 * `tests/grammar-analysis.test.ts` pin each rule to real tokenizer output.
 */

/* Building blocks. Spread them (`{ ...TE }`) so each rule can add its own `feature`. */

const TE: TokenTest = {
  surface: /^[てで]$/,
  pos: "particle",
  feature: "te-form",
};
const VERB: TokenTest = {
  pos: "verb",
};
const VERB_PLAIN: TokenTest = {
  pos: "verb",
  form: "plain",
};
const AUX_TA: TokenTest = {
  lemma: "た",
  pos: "auxiliary",
  form: "plain",
  feature: "past-ta",
};
const GOOD: TokenTest = {
  lemma: /^(いい|よい|良い)$/,
  pos: "adjective",
};
const NEGATIVE_END: TokenTest[] = [
  {
    lemma: /^(ない|ます)$/,
    pos: "auxiliary",
  },
  {
    lemma: "ん",
    pos: "auxiliary",
    optional: true,
  },
];

/** A non-independent helper verb after the te-form: 〜てしまう, 〜ておく, 〜てみる… */
function teHelper(slug: string, title: string, lemma: string | RegExp, feature: string): GrammarRule {
  return {
    slug,
    title,
    patterns: [[
      {
        ...VERB,
      },
      {
        ...TE,
      },
      {
        lemma,
        pos: "verb",
        posDetail: "非自立",
        feature,
      },
    ]],
  };
}

export const RULES: GrammarRule[] = [
  {
    slug: "te-shimau",
    title: "〜てしまう (completion / regret)",
    patterns: [
      [
        {
          ...VERB,
        },
        {
          ...TE,
        },
        {
          lemma: "しまう",
          pos: "verb",
          feature: "shimau",
        },
      ],
      [
        {
          ...VERB,
        },
        {
          lemma: /^(ちゃう|じゃう)$/,
          pos: "verb",
          feature: "chau-contraction",
        },
      ],
    ],
  },
  {
    slug: "te-iru",
    title: "〜ている",
    patterns: [
      [
        {
          ...VERB,
        },
        {
          ...TE,
        },
        {
          lemma: "いる",
          pos: "verb",
          posDetail: "非自立",
          feature: "iru",
        },
      ],
      [
        {
          ...VERB,
        },
        {
          lemma: "てる",
          pos: "verb",
          feature: "teru-contraction",
        },
      ],
    ],
  },
  {
    slug: "te-oku",
    title: "〜ておく (do in advance)",
    patterns: [
      [
        {
          ...VERB,
        },
        {
          ...TE,
        },
        {
          lemma: "おく",
          pos: "verb",
          posDetail: "非自立",
          feature: "oku",
        },
      ],
      [
        {
          ...VERB,
        },
        {
          lemma: /^(とく|どく)$/,
          pos: "verb",
          posDetail: "非自立",
          feature: "toku-contraction",
        },
      ],
    ],
  },
  teHelper("te-miru", "〜てみる (try doing)", "みる", "miru"),
  teHelper("te-kudasai", "〜てください (please do)", "くださる", "kudasaru"),
  teHelper("te-ageru", "〜てあげる (do for someone)", /^(あげる|やる)$/, "ageru"),
  teHelper("te-kureru", "〜てくれる (someone does for me)", "くれる", "kureru"),
  teHelper("te-morau", "〜てもらう (have someone do)", "もらう", "morau"),
  {
    slug: "te-kara",
    title: "〜てから (after doing)",
    patterns: [[
      {
        ...VERB,
      },
      {
        ...TE,
      },
      {
        surface: "から",
        pos: "particle",
        feature: "kara",
      },
    ]],
  },
  {
    slug: "te-mo-ii",
    title: "〜てもいい (permission)",
    patterns: [[
      {
        ...TE,
      },
      {
        surface: "も",
        pos: "particle",
      },
      {
        ...GOOD,
        feature: "ii",
      },
    ], [
      {
        ...TE,
      },
      {
        surface: "も",
        pos: "particle",
      },
      {
        lemma: /^(かまう|構う)$/,
        pos: "verb",
        feature: "kamawanai",
      },
      {
        lemma: "ない",
        pos: "auxiliary",
      },
    ]],
  },
  {
    slug: "te-mo",
    title: "〜ても (even if)",
    patterns: [[
      {
        ...TE,
      },
      {
        surface: "も",
        pos: "particle",
        feature: "mo",
      },
    ]],
    notFollowedBy: {
      lemma: /^(いい|よい|良い|かまう|構う)$/,
    },
  },
  {
    slug: "te-wa-ikenai",
    title: "〜てはいけない (must not)",
    patterns: [[
      {
        ...TE,
      },
      {
        surface: "は",
        pos: "particle",
      },
      {
        lemma: /^(いける|なる)$/,
        pos: "verb",
        feature: "ikenai",
      },
      ...NEGATIVE_END,
    ], [
      {
        surface: /^(ちゃ|じゃ)$/,
        pos: "particle",
        feature: "cha-contraction",
      },
      {
        lemma: /^(いける|なる)$/,
        pos: "verb",
        feature: "ikenai",
      },
      ...NEGATIVE_END,
    ]],
    // なくてはいけない is "must", a different point; don't report "must not" inside it.
    notPrecededBy: {
      lemma: "ない",
      pos: "auxiliary",
    },
  },
  {
    slug: "nakereba-naranai",
    title: "〜なければならない (must)",
    patterns: [
      [
        {
          lemma: "ない",
          pos: "auxiliary",
          form: "conditional",
          feature: "nakere",
        },
        {
          surface: "ば",
          pos: "particle",
        },
        {
          lemma: /^(いける|なる)$/,
          pos: "verb",
        },
        ...NEGATIVE_END,
      ],
      [
        {
          lemma: "ない",
          pos: "auxiliary",
          form: "continuative",
          feature: "naku",
        },
        {
          ...TE,
        },
        {
          surface: "は",
          pos: "particle",
        },
        {
          lemma: /^(いける|なる)$/,
          pos: "verb",
        },
        ...NEGATIVE_END,
      ],
      [
        {
          lemma: "ない",
          pos: "auxiliary",
          form: "continuative",
          feature: "naku",
        },
        {
          surface: "ちゃ",
          pos: "particle",
          feature: "nakucha-contraction",
        },
      ],
      [
        {
          lemma: "ない",
          pos: "auxiliary",
          form: "contracted",
          feature: "nakya-contraction",
        },
      ],
    ],
  },
  {
    slug: "tai",
    title: "〜たい (want to)",
    patterns: [[
      {
        ...VERB,
      },
      {
        lemma: "たい",
        pos: "auxiliary",
        feature: "tai",
      },
    ]],
  },
  {
    slug: "nagara",
    title: "〜ながら (while doing)",
    patterns: [[
      {
        ...VERB,
      },
      {
        surface: "ながら",
        pos: "particle",
        feature: "nagara",
      },
    ]],
  },
  {
    slug: "ta-koto-ga-aru",
    title: "〜たことがある (have done before)",
    patterns: [[
      {
        ...AUX_TA,
      },
      {
        lemma: "こと",
        pos: "noun",
      },
      {
        surface: /^[がも]$/,
        pos: "particle",
        optional: true,
      },
      {
        lemma: "ある",
        pos: "verb",
        feature: "aru",
      },
    ]],
  },
  {
    slug: "koto-ga-dekiru",
    title: "〜ことができる (can do)",
    patterns: [[
      {
        ...VERB_PLAIN,
      },
      {
        lemma: "こと",
        pos: "noun",
      },
      {
        surface: /^[がも]$/,
        pos: "particle",
        optional: true,
      },
      {
        lemma: "できる",
        pos: "verb",
        feature: "dekiru",
      },
    ]],
  },
  {
    slug: "volitional",
    title: "Volitional 〜う/〜よう (let's / I'll)",
    patterns: [[
      {
        pos: "verb",
        form: "irrealis",
      },
      {
        lemma: /^(う|よう)$/,
        pos: "auxiliary",
        feature: "volitional-u",
      },
    ]],
  },
  {
    slug: "you-to-omou",
    title: "〜(よ)うと思う (I'm thinking of doing)",
    patterns: [[
      {
        pos: "verb",
        form: "irrealis",
      },
      {
        lemma: /^(う|よう)$/,
        pos: "auxiliary",
        feature: "volitional-u",
      },
      {
        surface: "と",
        pos: "particle",
      },
      {
        lemma: /^(思う|考える)$/,
        pos: "verb",
        feature: "omou",
      },
    ]],
  },
  {
    slug: "tara",
    title: "〜たら (if / when)",
    patterns: [[
      {
        lemma: "た",
        pos: "auxiliary",
        form: "conditional",
        feature: "tara",
      },
    ]],
  },
  {
    slug: "ba-conditional",
    title: "〜ば (if)",
    patterns: [[
      {
        pos: ["verb", "adjective", "auxiliary"],
        form: "conditional",
        feature: "conditional-form",
      },
      {
        surface: "ば",
        pos: "particle",
      },
    ]],
    // Part of なければならない, which is its own point.
    notFollowedBy: {
      lemma: /^(いける|なる)$/,
    },
  },
  {
    slug: "kara-reason",
    title: "〜から (because)",
    patterns: [[
      {
        surface: "から",
        pos: "particle",
        posDetail: "接続助詞",
        feature: "conjunctive-kara",
      },
    ]],
  },
  {
    slug: "node",
    title: "〜ので (because)",
    patterns: [[
      {
        surface: "ので",
        pos: "particle",
        feature: "node",
      },
    ]],
  },
  {
    slug: "mae-ni",
    title: "〜前に (before doing)",
    patterns: [[
      {
        ...VERB_PLAIN,
      },
      {
        lemma: "前",
        pos: "noun",
        feature: "mae",
      },
      {
        surface: "に",
        pos: "particle",
      },
    ]],
  },
  {
    slug: "ta-ato-de",
    title: "〜た後で (after doing)",
    patterns: [[
      {
        ...AUX_TA,
      },
      {
        lemma: /^(後|あと)$/,
        pos: "noun",
        feature: "ato",
      },
      {
        surface: "で",
        pos: "particle",
        optional: true,
      },
    ]],
  },
  {
    slug: "tsumori",
    title: "〜つもり (intend to)",
    patterns: [[
      {
        pos: ["verb", "auxiliary"],
        form: "plain",
      },
      {
        lemma: "つもり",
        pos: "noun",
        feature: "tsumori",
      },
    ]],
  },
  {
    slug: "hou-ga-ii",
    title: "〜た方がいい (you'd better)",
    patterns: [[
      {
        lemma: /^(た|ない)$/,
        pos: "auxiliary",
        form: "plain",
      },
      {
        lemma: /^(方|ほう)$/,
        pos: "noun",
        feature: "hou",
      },
      {
        surface: "が",
        pos: "particle",
      },
      {
        ...GOOD,
        feature: "ii",
      },
    ]],
  },
  {
    slug: "kamoshirenai",
    title: "〜かもしれない (might)",
    patterns: [[
      {
        surface: "かも",
        pos: "particle",
        feature: "kamo",
      },
      {
        lemma: "しれる",
        pos: "verb",
      },
      ...NEGATIVE_END,
    ]],
  },
  {
    slug: "deshou",
    title: "〜でしょう / 〜だろう (probably)",
    patterns: [[
      {
        lemma: /^(です|だ)$/,
        pos: "auxiliary",
        form: "irrealis",
        feature: "deshou",
      },
      {
        lemma: "う",
        pos: "auxiliary",
      },
    ]],
  },
  {
    slug: "sugiru",
    title: "〜すぎる (too much)",
    patterns: [[
      {
        pos: ["verb", "adjective", "adjectival-noun"],
      },
      {
        lemma: "すぎる",
        pos: "verb",
        posDetail: "非自立",
        feature: "sugiru",
      },
    ]],
  },
  {
    slug: "yasui-nikui",
    title: "〜やすい / 〜にくい (easy / hard to do)",
    patterns: [[
      {
        ...VERB,
        form: "continuative",
      },
      {
        lemma: /^(やすい|にくい|づらい)$/,
        pos: "adjective",
        feature: "ease-adjective",
      },
    ]],
  },
  {
    slug: "hazu",
    title: "〜はず (should / expected to)",
    patterns: [[
      {
        lemma: "はず",
        pos: "noun",
        posDetail: "非自立",
        feature: "hazu",
      },
    ]],
  },
  {
    slug: "you-ni-naru",
    title: "〜ようになる (come to be able / start to)",
    patterns: [[
      {
        pos: ["verb", "auxiliary"],
        form: "plain",
      },
      {
        lemma: "よう",
        pos: "noun",
        feature: "you",
      },
      {
        surface: "に",
        pos: "particle",
      },
      {
        lemma: "なる",
        pos: "verb",
        feature: "naru",
      },
    ]],
  },
  {
    slug: "rashii",
    title: "〜らしい (apparently)",
    patterns: [[
      {
        lemma: "らしい",
        pos: "auxiliary",
        feature: "rashii",
      },
    ]],
  },
  {
    slug: "tari-tari",
    title: "〜たり〜たりする (doing things like)",
    patterns: [[
      {
        surface: /^(たり|だり)$/,
        pos: "particle",
        feature: "tari",
      },
    ]],
  },
  {
    slug: "to-iu",
    title: "〜という (called / that says)",
    patterns: [[
      {
        surface: "という",
        pos: "particle",
        feature: "to-iu",
      },
    ]],
  },
  {
    slug: "masu",
    title: "〜ます (polite)",
    patterns: [[
      {
        lemma: "ます",
        pos: "auxiliary",
        feature: "masu",
      },
    ]],
  },
];
