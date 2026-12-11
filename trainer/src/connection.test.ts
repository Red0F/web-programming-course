import { describe, expect, it } from "vitest";
import { normalizeApiBaseUrl } from "./connection";

describe("normalizeApiBaseUrl", () => {
  it("убирает пробелы и завершающий слэш", () => {
    expect(normalizeApiBaseUrl("  http://localhost:3001/  ")).toEqual({
      ok: true,
      value: "http://localhost:3001",
    });
  });

  it("сохраняет путь, если сервер опубликован не в корне", () => {
    expect(normalizeApiBaseUrl("https://example.com/api/")).toEqual({
      ok: true,
      value: "https://example.com/api",
    });
  });

  it("подсказывает двоеточие, если порт отделён точкой", () => {
    const result = normalizeApiBaseUrl("http://192.168.3.201.3001");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/двоеточие/i);
      expect(result.message).toContain("http://192.168.3.201:3001");
    }
  });

  it("отклоняет адрес без http или https", () => {
    const result = normalizeApiBaseUrl("ftp://localhost:3001");

    expect(result.ok).toBe(false);
  });

  it("требует непустой адрес", () => {
    const result = normalizeApiBaseUrl("   ");

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.message).toMatch(/Введите адрес API/);
    }
  });
});
