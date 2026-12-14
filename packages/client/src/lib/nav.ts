import type { LucideIcon } from "lucide-react";

import {
  ArrowDownUpIcon,
  BookAIcon,
  BookMarkedIcon,
  BookOpenIcon,
  BookOpenTextIcon,
  BotIcon,
  BrainIcon,
  CameraIcon,
  ChartColumnIcon,
  DatabaseIcon,
  DrillIcon,
  FolderTreeIcon,
  GraduationCapIcon,
  HeadphonesIcon,
  ImagesIcon,
  InboxIcon,
  LandmarkIcon,
  LanguagesIcon,
  LayoutGridIcon,
  LayersIcon,
  LightbulbIcon,
  ListChecksIcon,
  ListMusicIcon,
  MessagesSquareIcon,
  MicIcon,
  NotebookPenIcon,
  PackageOpenIcon,
  PenLineIcon,
  Repeat2Icon,
  ScrollTextIcon,
  SendIcon,
  SettingsIcon,
  SparklesIcon,
  SpellCheckIcon,
  TagsIcon,
  TargetIcon,
  TelescopeIcon,
  UserRoundIcon,
} from "lucide-react";

/**
 * The single source of truth for app navigation: the sidebar and the All pages index tile grid are both
 * derived from the sections below, so a new feature is added in exactly one place.
 *
 * The sections answer "what am I doing?", not "what table is this?":
 *   Today     — the plan for the day and everything flagged for later.
 *   Practice  — sitting down and doing the work (everything that earns XP).
 *   Review    — looking back at mistakes: corrections, their patterns, drill statistics.
 *   Knowledge — the reference bank the practice builds up.
 *   Material  — where the study material comes from.
 *   Setup     — moving data in and out, and how the app is wired up.
 *
 * **A parent that has its own page must list its children on that page, because the sidebar will
 * not.** The sidebar renders a page-backed parent as a single plain link and only expands
 * grouping-only parents (the ones with no `to`), so a hub page is the way in to its children. The
 * All pages is the exhaustive index and still tiles every child alongside its parent.
 */

/** A place you can navigate to — a sidebar link and an All pages tile. */
export interface NavDestination {
  /** Sidebar label and tile title. */
  title: string;
  to: string;
  icon: LucideIcon;
  /** One-line, second-person blurb shown on the All pages index tile. */
  description: string;
}

/** A destination that also nests children under it. */
export interface NavParent {
  title: string;
  icon: LucideIcon;
  /**
   * Omitted for grouping-only entries (e.g. Import & Export) that exist only to hold children —
   * those are the only parents the sidebar expands. A parent that sets `to` renders as a plain
   * sidebar link, so its page has to link to each child itself.
   */
  to?: string;
  /** Omitted alongside `to` — a grouping-only entry gets no tile of its own. */
  description?: string;
  children: readonly NavDestination[];
}

export type NavEntry = NavDestination | NavParent;

export interface NavSection {
  label: string;
  /** Shown under the section heading on the All pages index; the sidebar renders the label only. */
  description: string;
  items: readonly NavEntry[];
}

/** The primary call to action. The sidebar renders it as its own button with an XP progress bar. */
export const startSomething: NavDestination = {
  title: "Today",
  to: "/",
  icon: SparklesIcon,
  description: "See your XP per learning area and get a recommendation for what to practice next.",
};

/**
 * The first thing to look at when you sit down. The sidebar draws this section without a heading:
 * `startSomething` is its big button, and the rest sit directly under it — so "Today" appears once.
 */
const todaySection: NavSection = {
  label: "Today",
  description: "What's waiting on you right now.",
  items: [
    startSomething,
    {
      title: "Inbox",
      to: "/inbox",
      icon: InboxIcon,
      description: "Everything you flagged for later — corrections, grading, words, flashcards.",
    },
  ],
};

/** Sitting down and doing the work — every activity that earns XP, grouped by skill. */
const practiceSection: NavSection = {
  label: "Practice",
  description: "Sit down and do the work.",
  items: [
    {
      title: "Reading & Writing",
      to: "/reading-writing",
      icon: BookOpenTextIcon,
      description: "Pick a reading or writing task to sit down with.",
      children: [
        {
          title: "My Writing",
          to: "/my-writing",
          icon: PenLineIcon,
          description: "Compose and track your own writing.",
        },
        {
          title: "Reading Sessions",
          to: "/reading-sessions",
          icon: BookOpenIcon,
          description: "Track what you read and what you pull from it.",
        },
        {
          title: "Writing Prompts",
          to: "/writing-prompts",
          icon: LightbulbIcon,
          description: "Prompts to spark your own writing.",
        },
      ],
    },
    {
      title: "Speaking & Listening",
      to: "/speaking-listening",
      icon: MicIcon,
      description: "Pick something to listen to or say out loud.",
      children: [
        {
          title: "Listening Sessions",
          to: "/listening-sessions",
          icon: HeadphonesIcon,
          description: "Log and review focused listening practice.",
        },
        {
          title: "Shadowing Sessions",
          to: "/shadowing-sessions",
          icon: Repeat2Icon,
          description: "Repeat audio to sharpen pronunciation and rhythm.",
        },
        {
          title: "Dialogues",
          to: "/dialogues",
          icon: MessagesSquareIcon,
          description: "Multi-speaker scripts as a chat transcript you can practise against.",
        },
      ],
    },
    {
      title: "Exercises",
      to: "/exercises",
      icon: BookMarkedIcon,
      description:
        "Work through textbook and worksheet exercises, questions and answers in one place.",
    },
    {
      title: "Drill Log",
      to: "/drill-log",
      icon: TargetIcon,
      description: "Review your timed drills and what they turned up.",
      children: [
        {
          title: "Start Drills",
          to: "/drill-log/new",
          icon: DrillIcon,
          description: "Run a timed drill and log the mistakes you make.",
        },
        {
          title: "Drill mistake reasons",
          to: "/drill-log/reasons",
          icon: FolderTreeIcon,
          description: "The reasons you tag drill mistakes with.",
        },
      ],
    },
    {
      title: "Theory Sessions",
      to: "/theory-sessions",
      icon: BrainIcon,
      description: "Sit down with a grammar or theory topic and take notes.",
    },
    {
      title: "Tutor Lessons",
      to: "/tutor-lessons",
      icon: BookAIcon,
      description: "Records of your tutoring lessons.",
      children: [
        {
          title: "Start Lesson",
          to: "/tutor-lessons/new",
          icon: NotebookPenIcon,
          description: "Write up a tutoring lesson while it's still fresh.",
        },
      ],
    },
  ],
};

/** Looking back at what went wrong — corrections from people, and the patterns in your drills. */
const reviewSection: NavSection = {
  label: "Review",
  description: "Look back at your mistakes and what they have in common.",
  items: [
    {
      title: "Mistake Review",
      to: "/mistake-review",
      icon: ListChecksIcon,
      description: "Work through the corrections you've been given.",
      children: [
        {
          title: "Triage",
          to: "/mistake-review/triage",
          icon: SpellCheckIcon,
          description: "Sort new corrections into the rules you want to fix.",
        },
        {
          title: "Error Log",
          to: "/mistake-review/log",
          icon: ScrollTextIcon,
          description: "Every correction you've logged, in one place.",
        },
        {
          title: "Contrast sets",
          to: "/mistake-review/groups",
          icon: LayersIcon,
          description: "Contrast sets and phrase cards built from mistakes that keep coming back.",
        },
      ],
    },
    {
      title: "Drill statistics",
      to: "/drill-log/stats",
      icon: ChartColumnIcon,
      description: "See which drill mistakes keep coming back.",
    },
  ],
};

/** The reference bank the practice builds up — one entry per thing you accumulate. */
const knowledgeSection: NavSection = {
  label: "Knowledge",
  description: "Everything you've learned, in one bank.",
  items: [
    {
      // One entry for the whole unified page — bank / mine / study / all are its `?view=` tabs, so
      // extra sidebar shortcuts would only light up together (the active check ignores search).
      title: "Sentences",
      to: "/sentences",
      icon: ScrollTextIcon,
      description: "Every sentence you've banked, written, or set aside to study.",
      children: [
        {
          title: "Themes",
          to: "/themes",
          icon: TagsIcon,
          description: "Manage the themes your sentences are tagged with.",
        },
        {
          title: "Sentence Lists",
          to: "/sentence-lists",
          icon: ListMusicIcon,
          description:
            "Named collections of sentences of any kind, to shadow or just keep together.",
        },
      ],
    },
    {
      title: "Vocabulary",
      to: "/vocabulary",
      icon: BookOpenIcon,
      description: "Words you're building fluency with.",
    },
    {
      title: "Kanji",
      to: "/kanji",
      icon: LanguagesIcon,
      description: "Every character you've met, how often, and where.",
    },
    {
      title: "Grammar",
      to: "/grammar",
      icon: SpellCheckIcon,
      description: "Your own notes on grammar points, with the sheets that practise them.",
    },
    {
      title: "Culture",
      to: "/culture",
      icon: LandmarkIcon,
      description: "Cultural notes worth remembering — your own and from AI Lessons.",
      children: [
        {
          title: "Culture Topics",
          to: "/culture/topics",
          icon: TagsIcon,
          description: "Manage the topics your culture notes are filed under.",
        },
      ],
    },
  ],
};

/** Where the material comes from: the shelves you mine, and the people and captures behind them. */
const materialSection: NavSection = {
  label: "Material",
  description: "Where your study material comes from.",
  items: [
    {
      title: "Library",
      to: "/library",
      icon: TelescopeIcon,
      description: "The books, shows, and articles you're working through.",
    },
    {
      title: "AI Lessons",
      to: "/ai-lessons",
      icon: GraduationCapIcon,
      description: "AI Lesson notes and material to draw from.",
    },
    {
      title: "Captures",
      to: "/captures",
      icon: ImagesIcon,
      description: "Everything you've captured, ready to process.",
      children: [
        {
          title: "Capture",
          to: "/capture",
          icon: CameraIcon,
          description: "Snap or paste text and run it through OCR to mine sentences.",
        },
      ],
    },
    {
      // The local free-text provenance table for sentences, kept a sibling of Resources rather than
      // nested under it: /collections is the bookmarks-backed browser and never links here, and a
      // hub may only own children it actually surfaces. The rename off "Sources" separates the two.
      title: "Origins",
      to: "/origins",
      icon: DatabaseIcon,
      description: "Where your sentences come from — books, shows, articles.",
    },
    {
      title: "Tutors",
      to: "/tutors",
      icon: UserRoundIcon,
      description: "The tutors you take lessons with.",
    },
  ],
};

/** Moving the bank in and out, plus the two footer items the sidebar pins to the bottom. */
const setupSection: NavSection = {
  label: "Setup",
  description: "Import, export, and how the app is wired up.",
  items: [
    {
      title: "Import & Export",
      icon: ArrowDownUpIcon,
      children: [
        {
          title: "Migaku import",
          to: "/migaku-import",
          icon: PackageOpenIcon,
          description: "Bring in a Migaku or Anki deck and pick what to keep.",
        },
        {
          title: "Renshuu export",
          to: "/renshuu",
          icon: SendIcon,
          description: "Export sentences to Renshuu for drilling.",
        },
        {
          title: "Anki export",
          to: "/anki",
          icon: LayersIcon,
          description: "Export sentences to Anki flashcards.",
        },
      ],
    },
    {
      title: "LLM log",
      to: "/llm-log",
      icon: BotIcon,
      description: "Every call an LLM made to the study API, with what it sent and got back.",
    },
  ],
};

/**
 * The exhaustive index page, which tiles every destination below. It is deliberately not in a
 * section — it would tile itself — so the sidebar footer and the Today page link to it by hand.
 */
export const allPages: NavDestination = {
  title: "All pages",
  to: "/all",
  icon: LayoutGridIcon,
  description: "Every part of the app, grouped by what you'd be doing.",
};

/** Pinned to the bottom of the sidebar, below the scrolling sections. */
export const navFooterItems: readonly NavDestination[] = [
  {
    title: "Learner Profile",
    to: "/profile",
    icon: TargetIcon,
    description: "Set your daily XP goal and see how you're tracking against it.",
  },
  {
    title: "Settings",
    to: "/settings",
    icon: SettingsIcon,
    description: "OCR keys, bookmarks sources, and more.",
  },
];

/** The sidebar's sections, in order. The first is Today, which the sidebar folds into its button. */
export const navSections: readonly NavSection[] = [
  todaySection,
  practiceSection,
  reviewSection,
  knowledgeSection,
  materialSection,
  setupSection,
];

/**
 * Every section as the All pages index renders them. The footer items join Setup there, so the All pages index
 * stays the exhaustive index while the sidebar keeps them pinned to its bottom edge.
 */
export const allNavSections: readonly NavSection[] = [
  ...navSections.slice(0, -1),
  {
    ...setupSection,
    items: [...setupSection.items, ...navFooterItems],
  },
];

/** Flatten a section into All pages tiles: nested children sit alongside their parent. */
export function sectionTiles(section: NavSection): NavDestination[] {
  return section.items.flatMap(item => {
    if (!("children" in item)) return [item];
    const parent: NavDestination[] =
      item.to && item.description
        ? [
            {
              title: item.title,
              to: item.to,
              icon: item.icon,
              description: item.description,
            },
          ]
        : [];
    return [...parent, ...item.children];
  });
}
