// The daily-question queue is shared with the API (types/src/daily-question.ts), so the LLM-facing
// daily options serve the same question the Start page does. Re-exported for existing client imports.
export {
  dailyQuestionQueue,
  dailyQuestionSlots,
  entriesWithAnswer,
  isLabelOnlyPrompt,
  workingAnswerSheet,
} from "@sentence-bank/types";
export type { DailyQuestion, DailyQuestionSlot, DailyQuestionStep } from "@sentence-bank/types";
