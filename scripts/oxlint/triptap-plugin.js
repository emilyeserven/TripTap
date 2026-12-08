// Repo-local oxlint JS plugin (loaded through `jsPlugins` in `.oxlintrc.json`) for the checks that
// used to be ESLint `no-restricted-syntax` selectors, which oxlint doesn't implement.

/**
 * `crypto.randomUUID` only exists in a secure context, so it's undefined when the app is served
 * over plain HTTP (e.g. a LAN/Tailnet host). Client code must use `newId()` from `@/lib/id`,
 * which falls back to `getRandomValues`.
 */
const noRandomUuid = {
  meta: {
    type: "problem",
    docs: {
      description: "Disallow `crypto.randomUUID`, which is undefined over plain HTTP.",
    },
    messages: {
      useNewId: "crypto.randomUUID is undefined over plain HTTP — use newId() from @/lib/id.",
    },
    schema: [],
  },
  create(context) {
    return {
      MemberExpression(node) {
        const { property } = node;
        const name =
          property.type === "Identifier" && !node.computed
            ? property.name
            : property.type === "Literal"
              ? property.value
              : undefined;
        if (name === "randomUUID") {
          context.report({
            node,
            messageId: "useNewId",
          });
        }
      },
    };
  },
};

export default {
  meta: {
    name: "triptap",
  },
  rules: {
    "no-random-uuid": noRandomUuid,
  },
};
