import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";
import type { Task } from "./domain";

const sets = [
  {
    id: "web-basics",
    title: "Основы веб-программирования",
    taskCount: 4,
  },
  {
    id: "web-advanced",
    title: "Веб-программирование — повышенный модуль",
    taskCount: 3,
  },
];

const advancedTasks: Task[] = [
  {
    id: "ts-advanced",
    kind: "single-choice",
    topic: "typescript",
    prompt: "Что проверяет strictNullChecks?",
    options: [
      { id: "a", label: "Возможность null и undefined" },
      { id: "b", label: "Скорость сборки" },
    ],
  },
  {
    id: "react-advanced",
    kind: "short-text",
    topic: "react",
    prompt: "Опишите путь ответа от формы до результата.",
  },
];

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function mockFetch() {
  const calls: Array<{
    url: string;
    method: string;
    headers: Headers;
    body: unknown;
  }> = [];

  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = (init.method ?? "GET").toUpperCase();
      const headers = new Headers(init.headers);
      const body =
        typeof init.body === "string" ? JSON.parse(init.body) : undefined;

      calls.push({ url, method, headers, body });

      const path = new URL(url).pathname;

      if (path === "/api/available-sets") {
        return json(200, { sets, currentAttemptId: null });
      }

      if (path === "/api/attempts" && method === "POST") {
        return json(201, {
          id: "attempt-1",
          setId: "web-advanced",
          tasks: advancedTasks,
          status: "in-progress",
          answers: [],
        });
      }

      return json(404, {
        error: { code: "NOT_FOUND", message: "Нет такого маршрута." },
      });
    }
  );

  vi.stubGlobal("fetch", fetchMock);
  return calls;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("App: подключение к серверу", () => {
  it("не отправляет запрос, если код доступа пуст", async () => {
    const calls = mockFetch();
    const user = userEvent.setup();

    render(<App />);
    await user.click(screen.getByRole("button", { name: "Подключиться" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Введите код доступа"
    );
    expect(calls).toHaveLength(0);
  });

  it("подсказывает двоеточие, если порт отделён точкой", async () => {
    const calls = mockFetch();
    const user = userEvent.setup();

    render(<App />);

    const address = screen.getByRole("textbox", { name: /Адрес API/ });
    await user.clear(address);
    await user.type(address, "http://192.168.3.201.3001");
    await user.type(
      screen.getByRole("textbox", { name: /Код доступа/ }),
      "DEMO-A6"
    );
    await user.click(screen.getByRole("button", { name: "Подключиться" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/двоеточие/i);
    expect(calls).toHaveLength(0);
  });

  it("передаёт код в заголовке и запускает выбранный модуль", async () => {
    const calls = mockFetch();
    const user = userEvent.setup();

    render(<App />);

    await user.type(
      screen.getByRole("textbox", { name: /Код доступа/ }),
      "DEMO-A6"
    );
    await user.click(screen.getByRole("button", { name: "Подключиться" }));

    const advanced = await screen.findByRole("article", {
      name: /повышенный модуль/i,
    });
    expect(within(advanced).getByText("3 задания")).toBeInTheDocument();

    await user.click(within(advanced).getByRole("button", { name: "Начать" }));
    await screen.findByRole("heading", { name: advancedTasks[0].prompt });

    const available = calls.find(call =>
      call.url.endsWith("/api/available-sets")
    );
    expect(available).toBeDefined();
    expect(available?.method).toBe("GET");
    expect(available?.headers.get("X-Access-Code")).toBe("DEMO-A6");

    const attempt = calls.find(call => call.url.endsWith("/api/attempts"));
    expect(attempt).toBeDefined();
    expect(attempt?.method).toBe("POST");
    expect(attempt?.headers.get("X-Access-Code")).toBe("DEMO-A6");
    expect(attempt?.body).toEqual({ setId: "web-advanced" });
  });
});
