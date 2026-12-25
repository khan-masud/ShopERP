import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import ts from "typescript";
import { bn } from "../../lib/i18n/bn";
import { translate } from "../../lib/i18n/translate";

const root = path.resolve(import.meta.dirname, "../..");

/** These messages are for whoever installs the app or calls the API, not for the shop. */
const FOR_DEVELOPERS =
  /^lib\/server\/(db|env|auth|schema\/.*)\.ts$|^lib\/server\/idempotency\.ts$|^components\/providers\//;

/** Fields whose text is shown through t(), and texts that are shown as they are. */
const SHOWN_FIELDS = new Set(["label", "title", "description", "problem"]);
const VALIDATORS = /^(min|max|nonnegative|positive|regex|email|refine|length|int)$/;

function* sourceFiles(folder: string): Generator<string> {
  for (const entry of readdirSync(path.join(root, folder), { withFileTypes: true })) {
    const name = `${folder}/${entry.name}`;
    if (entry.isDirectory()) yield* sourceFiles(name);
    else if (/\.tsx?$/.test(name) && name !== "lib/i18n/bn.ts") yield name;
  }
}

const places = (text: string) => text.match(/\{\w+\}/g)?.sort() ?? [];
/** A sentence of the server has its values already, so only the words around them count. */
const shape = (text: string) => text.replace(/\{[^}]*\}/g, "{}");

function collectTexts() {
  const exact = new Map<string, string>();
  const sentences = new Map<string, string>();

  for (const file of ["app", "components", "lib"].flatMap((folder) => [...sourceFiles(folder)])) {
    const source = ts.createSourceFile(
      file,
      readFileSync(path.join(root, file), "utf8"),
      ts.ScriptTarget.Latest,
      true,
    );

    const add = (node: ts.Node | undefined, list = exact) => {
      if (!node) return;
      if (ts.isStringLiteralLike(node)) list.set(node.text, file);
      else if (ts.isConditionalExpression(node)) {
        add(node.whenTrue, list);
        add(node.whenFalse, list);
      } else if (ts.isBinaryExpression(node)) add(node.right, list);
      else if (ts.isTemplateExpression(node)) {
        sentences.set(node.head.text + node.templateSpans.map((span) => `{}${span.literal.text}`).join(""), file);
      }
    };

    const visit = (node: ts.Node) => {
      if (ts.isCallExpression(node)) {
        const name = node.expression.getText(source);
        if (name === "t" || name === "titled") add(node.arguments[0]);
        else if (
          ts.isPropertyAccessExpression(node.expression) &&
          VALIDATORS.test(node.expression.name.text) &&
          !FOR_DEVELOPERS.test(file)
        ) {
          node.arguments.filter(ts.isStringLiteralLike).forEach((text) => add(text, sentences));
        }
      } else if (ts.isNewExpression(node) && !FOR_DEVELOPERS.test(file)) {
        const name = node.expression.getText(source);
        if (name === "Error" || name === "ApiError") node.arguments?.forEach((item) => add(item, sentences));
      } else if (ts.isPropertyAssignment(node) && SHOWN_FIELDS.has(node.name.getText(source))) {
        if (file !== "app/layout.tsx" && file !== "app/manifest.ts") add(node.initializer);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }

  return { exact, sentences };
}

test("every text of the app has a Bangla translation", () => {
  const { exact, sentences } = collectTexts();
  assert.ok(exact.size > 800, "the texts were not found");

  const isWords = (text: string) => /[A-Za-z]{2}/.test(text.replace(/\{\w*\}/g, ""));
  const shapes = new Set(Object.keys(bn).map(shape));
  const missing = [
    ...[...exact].filter(([text]) => isWords(text) && !Object.hasOwn(bn, text)),
    ...[...sentences].filter(([text]) => isWords(text) && !shapes.has(shape(text))),
  ].map(([text, file]) => `${file}: ${text}`);

  assert.deepEqual(missing, []);
});

test("a translation keeps every place for a value", () => {
  for (const [text, translation] of Object.entries(bn)) {
    assert.deepEqual(places(translation), places(text), text);
    assert.ok(translation.trim(), text);
  }
});

test("translates texts, sentences with values and sentences of the server", () => {
  assert.equal(translate("bn", "Save"), "সেভ করুন");
  assert.equal(translate("en", "Edit {name}", { name: "Karim" }), "Edit Karim");
  assert.equal(translate("bn", "Edit {name}", { name: "Karim" }), "Karim বদলান");
  assert.equal(
    translate("bn", "Insufficient stock for Miniket Rice: 1.5 left"),
    "Miniket Rice-এর স্টক কম: আছে 1.5",
  );
  assert.equal(translate("bn", "Received by Cash"), "ক্যাশ দিয়ে পাওয়া");
  assert.equal(translate("bn", "Something nobody translated"), "Something nobody translated");
});
