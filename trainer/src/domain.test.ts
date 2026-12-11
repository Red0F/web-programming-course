import { describe, expect, it } from "vitest";
import {
  countProgress,
  isAnswerFilled,
  type Answer,
  type TrainingSet,
} from "./domain";

const set: TrainingSet = {
  id: "test-set",
  title: "Тестовый модуль",
  tasks: [
    {
      id: "choice-1",
      kind: "single-choice",
      topic: "typescript",
      prompt: "Выберите вариант",
      options: [
        { id: "a", label: "Первый" },
        { id: "b", label: "Второй" },
      ],
    },
    {
      id: "text-1",
      kind: "short-text",
      topic: "react",
      prompt: "Объясните ответ",
    },
  ],
};

describe("isAnswerFilled", () => {
  it("не считает строку из пробелов текстовым ответом", () => {
    expect(
      isAnswerFilled({ taskId: "text-1", kind: "short-text", text: "  \n\t " })
    ).toBe(false);
  });

  it("считает непустой текст заполненным ответом", () => {
    expect(
      isAnswerFilled({ taskId: "text-1", kind: "short-text", text: "Ответ" })
    ).toBe(true);
  });

  it("считает выбранный вариант заполненным ответом", () => {
    expect(
      isAnswerFilled({ taskId: "choice-1", kind: "single-choice", optionId: "a" })
    ).toBe(true);
  });
});

describe("countProgress", () => {
  it("учитывает только заполненные ответы подходящего вида", () => {
    const answers: Answer[] = [
      { taskId: "choice-1", kind: "single-choice", optionId: "b" },
      { taskId: "text-1", kind: "short-text", text: "   " },
    ];

    expect(countProgress(set, answers)).toEqual({ filled: 1, total: 2 });
  });
});
