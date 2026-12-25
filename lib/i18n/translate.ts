import { bn } from "@/lib/i18n/bn";
import type { Language } from "@/lib/i18n/language";

/**
 * The English text is the key, so a text without a translation still reads well.
 * Values go into {named} places: t("{count} items", { count: 3 }).
 */
export type TextValues = Record<string, string | number | null | undefined>;
export type Translate = (text: string, values?: TextValues) => string;

const dictionaries: Partial<Record<Language, Record<string, string>>> = { bn };

const fill = (text: string, values: TextValues) =>
  text.replace(/\{(\w+)\}/g, (place, name: string) =>
    name in values ? String(values[name] ?? "") : place,
  );

type Pattern = { expression: RegExp; names: string[]; translation: string };
const patterns = new Map<Language, Pattern[]>();

function patternsOf(language: Language) {
  let list = patterns.get(language);
  if (!list) {
    list = Object.entries(dictionaries[language] ?? {})
      .filter(([text]) => text.includes("{"))
      // The longest fixed text is the most exact match.
      .sort(([left], [right]) => right.replace(/\{\w+\}/g, "").length - left.replace(/\{\w+\}/g, "").length)
      .map(([text, translation]) => {
        const names: string[] = [];
        const source = text
          .split(/(\{\w+\})/)
          .map((part) => {
            const name = part.match(/^\{(\w+)\}$/)?.[1];
            if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            names.push(name);
            return "(.+?)";
          })
          .join("");
        return { expression: new RegExp(`^${source}$`, "s"), names, translation };
      })
      // A pattern that is nearly all values would match any sentence.
      .filter(({ expression }) => /[A-Za-z]{3}/.test(expression.source));
    patterns.set(language, list);
  }

  return list;
}

/** A value such as a payment method is a text of the app itself. */
function translateWord(language: Language, word: string) {
  const dictionary = dictionaries[language];
  return dictionary && Object.hasOwn(dictionary, word) ? dictionary[word] : word;
}

/** Finds the translation of a sentence that the server has already filled in. */
function translateFilled(language: Language, text: string) {
  for (const { expression, names, translation } of patternsOf(language)) {
    const match = text.match(expression);
    if (match) {
      return fill(translation, Object.fromEntries(names.map((name, index) => [name, translateWord(language, match[index + 1])])));
    }
  }

  return null;
}

export function translate(language: Language, text: string, values?: TextValues) {
  const dictionary = dictionaries[language];
  const known = dictionary && Object.hasOwn(dictionary, text) ? dictionary[text] : undefined;

  if (known === undefined && dictionary && !values) {
    return translateFilled(language, text) ?? text;
  }

  return values ? fill(known ?? text, values) : (known ?? text);
}

export function createTranslate(language: Language): Translate {
  return (text, values) => translate(language, text, values);
}
