/**
 * Documentation for the capture (OCR) routes: captures, OCR and parse templates. Response schemas
 * mirror `Capture`, `OcrResult` and `ParseTemplate` in `types/src/index.ts`. See `./docs.ts`.
 */

import type { DocResponsesConfig, Schema } from "@/routes/schemas/docs";

import {
  arr,
  errorResponse,
  int,
  nullableStr,
  num,
  obj,
  str,
  validationError,
} from "@/routes/schemas/docs";
import { vocabSchema } from "@/routes/schemas/vocab-docs";

const strings = (description: string) =>
  arr(description, {
    type: "string",
  });

const invalidId = errorResponse("The id is not a UUID.");
const captureNotFound = errorResponse("`Capture not found`.");

const ocrBlock = obj("One recognized block of text.", {
  text: str("The recognized text."),
  bbox: arr("Bounding box: four [x, y] points (top-left, top-right, bottom-right, bottom-left).", {
    type: "array",
    items: {
      type: "number",
    },
  }),
  confidence: num("Recognition confidence, 0–1."),
  lang: str("Detected script, e.g. `ja` or `en`."),
  engine: str("The engine that produced the text."),
});

const cleanedBlocks = obj(
  "The workbench cleanup of the OCR blocks, or null until first saved.",
  {
    lines: arr(
      "Editable lines.",
      obj("A line.", {
        id: str("Line id."),
        text: str("The (fixed) text."),
        lang: str("Language code, e.g. `ja`."),
        role: str(
          "`text`, `furigana`, `translation`, `structure` (page furniture) or `ignore`. The last two are " +
            "left out of derived items.",
        ),
        group: str("The group (stitch) it belongs to."),
      }),
    ),
    groups: arr(
      "Stitches: runs of lines that join into one item.",
      obj("A group.", {
        id: str("Group id."),
        kind: str("`sentence` or `vocab`."),
        link: nullableStr(
          "Groups sharing a link derive one item (e.g. text + translation); null = standalone.",
        ),
      }),
    ),
    ignoredLangs: strings('Language codes excluded from derivation, e.g. ["zh"].'),
  },
  true,
);

const captureSummary: Record<string, Schema> = {
  id: str("Capture id (UUID)."),
  title: nullableStr("Optional label."),
  text: str("The full OCR text, kept untouched as the source of truth."),
  cleanedText: nullableStr("A tidied copy of `text`, or null."),
  engines: strings("OCR engines that contributed."),
  sourceId: nullableStr("The Origin (`/api/sources`) it came from, or null."),
  page: nullableStr("Where in the origin, e.g. `p. 12`."),
  notes: nullableStr("Free notes."),
  status: str("`new` (just scanned) or `parsed` (mined into sentences/vocab)."),
  hasImage: {
    type: "boolean",
    description: "The original image is stored (GET /api/captures/{id}/image).",
  },
  imageWidth: {
    ...int("Image width in px, or null (none, or undecodable e.g. HEIC)."),
    nullable: true,
  },
  imageHeight: {
    ...int("Image height in px, or null."),
    nullable: true,
  },
  createdAt: str("Saved (ISO timestamp)."),
};

const capture = obj(
  "A capture: an OCR'd image and its text, the raw material for mining sentences and vocab.",
  {
    ...captureSummary,
    blocks: arr("Per-block OCR detail, top to bottom.", ocrBlock),
    cleanedBlocks,
    imageMime: nullableStr("The stored image's MIME type, or null."),
  },
);

const sentences = arr(
  "Sentences mined from the capture, in their manual order.",
  obj("A sentence, shaped like GET /api/sentences/{id}.", {}),
);

export const captureDocs = {
  list: {
    docResponses: {
      200: arr(
        "Every capture, newest first (summaries: no blocks or cleanedBlocks).",
        obj("A capture summary.", captureSummary),
      ),
    },
  },
  get: {
    docResponses: {
      200: capture,
      400: invalidId,
      404: captureNotFound,
    },
  },
  sentences: {
    docResponses: {
      200: sentences,
      400: invalidId,
    },
  },
  reorder: {
    docResponses: {
      200: sentences,
      400: validationError,
      404: captureNotFound,
    },
  },
  vocab: {
    docResponses: {
      200: arr("Vocab mined from the capture, oldest first. Empty for an unknown id.", vocabSchema),
      400: invalidId,
    },
  },
  image: {
    docResponses: {
      200: {
        description: "The original image (binary), with its own Content-Type.",
      },
      400: invalidId,
      404: errorResponse("`Capture image not found` (no image, or no capture)."),
    },
  },
  create: {
    docResponses: {
      201: {
        ...capture,
        description: "Saved. The new capture.",
      },
      400: errorResponse(
        "`Expected a \\`payload\\` field with the capture JSON`, `\\`payload\\` must be valid JSON`, " +
          "or `\\`payload\\` requires a non-empty text plus blocks[] and engines[]`.",
      ),
    },
  },
  update: {
    docResponses: {
      200: {
        ...capture,
        description: "Updated. The whole capture.",
      },
      400: validationError,
      404: captureNotFound,
    },
  },
  remove: {
    docResponses: {
      204: {
        description:
          "Deleted, with its image. Sentences and vocab mined from it stay (their captureId is cleared).",
        type: "null",
      },
      400: invalidId,
      404: captureNotFound,
    },
  },
} satisfies Record<string, DocResponsesConfig>;

export const ocrDocs = {
  docResponses: {
    200: obj("The recognized text.", {
      blocks: arr("Per-block results, top to bottom.", ocrBlock),
      fullText: str("All blocks joined."),
    }),
    400: errorResponse("`Expected an image file upload` (no file part)."),
    502: errorResponse("Every configured OCR backend failed."),
    503: errorResponse(
      "No OCR backend is configured (self-hosted URL, OCR.space or Google Vision key).",
    ),
  },
} satisfies DocResponsesConfig;
