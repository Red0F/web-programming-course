export const DEFAULT_API_URL = "http://localhost:3001";

export type NormalizedApiBase =
  | { ok: true; value: string }
  | { ok: false; message: string };

const DOTTED_PORT = /^https?:\/\/\d{1,3}(?:\.\d{1,3}){3}\.\d+$/;

export function normalizeApiBaseUrl(input: string): NormalizedApiBase {
  const trimmed = input.trim();

  if (trimmed === "") {
    return { ok: false, message: "Введите адрес API." };
  }

  let url: URL;

  try {
    url = new URL(trimmed);
  } catch {
    if (DOTTED_PORT.test(trimmed)) {
      return {
        ok: false,
        message:
          "Похоже, порт отделён точкой. Используйте двоеточие, например http://192.168.3.201:3001.",
      };
    }

    return {
      ok: false,
      message:
        "Адрес API записан неверно. Укажите его в виде http://host:port.",
    };
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return {
      ok: false,
      message: "Адрес API должен начинаться с http:// или https://.",
    };
  }

  return { ok: true, value: `${url.origin}${url.pathname}`.replace(/\/+$/, "") };
}
