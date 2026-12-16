import assert from "node:assert/strict";
import { describe, it, test } from "node:test";

import { hermesChatCompletionsUrl } from "@sentence-bank/types";

import { buildApp } from "@/app";
import { hermesFailureMessage, readChatCompletion } from "@/services/hermes";

describe("hermesChatCompletionsUrl", () => {
  it("appends the chat-completions path to a base, a /v1 base or a profile prefix", () => {
    assert.equal(hermesChatCompletionsUrl("http://pi:8642"), "http://pi:8642/v1/chat/completions");
    assert.equal(
      hermesChatCompletionsUrl("http://pi:8642/v1/"),
      "http://pi:8642/v1/chat/completions",
    );
    assert.equal(
      hermesChatCompletionsUrl(" http://pi:8642/p/jp-study/ "),
      "http://pi:8642/p/jp-study/v1/chat/completions",
    );
  });

  it("assumes http:// when no scheme was typed", () => {
    assert.equal(hermesChatCompletionsUrl("pi:8642"), "http://pi:8642/v1/chat/completions");
    assert.equal(
      hermesChatCompletionsUrl("https://hermes.example.ts.net"),
      "https://hermes.example.ts.net/v1/chat/completions",
    );
  });
});

describe("hermesFailureMessage", () => {
  const url = "http://pi:8642/v1/chat/completions";

  it("names the URL and the reason when Hermes can't be reached", () => {
    const message = hermesFailureMessage(url, {
      kind: "network",
      reason: "connection refused (ECONNREFUSED)",
    });
    assert.match(message, /Couldn't reach Hermes at http:\/\/pi:8642/);
    assert.match(message, /ECONNREFUSED/);
    assert.match(message, /API_SERVER_HOST/);
  });

  it("explains localhost inside Docker", () => {
    const message = hermesFailureMessage("http://localhost:8642/v1/chat/completions", {
      kind: "network",
      reason: "connection refused (ECONNREFUSED)",
    });
    assert.match(message, /localhost is TripTap's own container/);
  });

  it("points at the key on 401 and the URL on 404", () => {
    assert.match(hermesFailureMessage(url, { kind: "status", status: 401 }), /API_SERVER_KEY/);
    assert.match(hermesFailureMessage(url, { kind: "status", status: 404 }), /API server's base/);
  });
});

describe("readChatCompletion", () => {
  it("returns the first choice's text and the model", () => {
    assert.deepEqual(
      readChatCompletion({
        model: "jp-study",
        choices: [
          {
            message: {
              content: '{"words":[]}',
            },
          },
        ],
      }),
      {
        content: '{"words":[]}',
        model: "jp-study",
      },
    );
  });

  it("is null when there is no text", () => {
    assert.equal(
      readChatCompletion({
        choices: [],
      }),
      null,
    );
    assert.equal(
      readChatCompletion({
        choices: [
          {
            message: {
              content: "  ",
            },
          },
        ],
      }),
      null,
    );
    assert.equal(readChatCompletion(null), null);
  });
});

test("POST /api/hermes/complete requires a prompt", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "POST",
    url: "/api/hermes/complete",
    payload: {
      prompt: "",
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("PATCH /api/settings/hermes rejects unknown-typed values", async () => {
  const app = await buildApp();
  const res = await app.inject({
    method: "PATCH",
    url: "/api/settings/hermes",
    payload: {
      // An object can't be coerced to `string | null`, so validation rejects it before the handler runs.
      url: {
        nested: true,
      },
    },
  });
  assert.equal(res.statusCode, 400);
  await app.close();
});
