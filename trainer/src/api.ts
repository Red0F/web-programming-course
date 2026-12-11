import type { Answer, Task, TaskId, TrainingSet } from "./domain";

export type SetSummary = {
  id: string;
  title: string;
  taskCount: number;
};

export type AvailableSets = {
  sets: SetSummary[];
  currentAttemptId: string | null;
};

export type RemoteAttemptStatus = "in-progress" | "submitted";

export type RemoteAttempt = {
  id: string;
  setId: string;
  tasks?: Task[];
  status: RemoteAttemptStatus;
  answers: Answer[];
};

export type RemoteResultItemStatus =
  | "correct"
  | "incorrect"
  | "unanswered"
  | "pending-review";

export type RemoteResultItem = {
  taskId: TaskId;
  status: RemoteResultItemStatus;
  score: number | null;
  maxScore: number;
  feedback: string;
};

export type RemoteResult = {
  attemptId: string;
  status: "graded" | "pending-review";
  score: number | null;
  maxScore: number;
  items: RemoteResultItem[];
};

export type ApiClientConfig = {
  baseUrl: string;
  accessCode: string;
};

export type ApiClient = {
  fetchAvailableSets: () => Promise<AvailableSets>;
  createAttempt: (setId: string) => Promise<RemoteAttempt>;
  getAttempt: (attemptId: string) => Promise<RemoteAttempt>;
  putAnswer: (attemptId: string, answer: Answer) => Promise<RemoteAttempt>;
  deleteAnswer: (attemptId: string, taskId: TaskId) => Promise<RemoteAttempt>;
  submitAttempt: (attemptId: string) => Promise<RemoteResult>;
  getResult: (attemptId: string) => Promise<RemoteResult>;
};

export class ApiRequestError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

let demoFailEnabled = false;

export function setDemoFailEnabled(enabled: boolean) {
  demoFailEnabled = enabled;
}

export function toApiMessage(error: unknown): string {
  if (error instanceof ApiRequestError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return "Неизвестная ошибка.";
}

export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const accessCode = config.accessCode.trim();

  async function request<T>(
    path: string,
    options: RequestInit = {},
  ): Promise<T> {
    const headers = new Headers(options.headers);

    if (options.body !== undefined) {
      headers.set("Content-Type", "application/json");
    }

    if (accessCode !== "") {
      headers.set("X-Access-Code", accessCode);
    }

    if (demoFailEnabled) {
      headers.set("X-Demo-Fail", "1");
    }

    let response: Response;

    try {
      response = await fetch(`${baseUrl}${path}`, {
        ...options,
        headers,
      });
    } catch {
      throw new ApiRequestError(
        0,
        "NETWORK_ERROR",
        "Нет соединения с учебным сервером.",
      );
    }

    let body: unknown = null;

    try {
      body = await response.json();
    } catch {
      body = null;
    }

    if (!response.ok) {
      const errorBody =
        isRecord(body) && isRecord(body.error) ? body.error : null;

      const code =
        typeof errorBody?.code === "string"
          ? errorBody.code
          : "HTTP_ERROR";

      const message =
        typeof errorBody?.message === "string"
          ? errorBody.message
          : `HTTP ${response.status}`;

      throw new ApiRequestError(response.status, code, message);
    }

    return body as T;
  }

  return {
    fetchAvailableSets() {
      return request<AvailableSets>("/api/available-sets");
    },

    createAttempt(setId: string) {
      return request<RemoteAttempt>("/api/attempts", {
        method: "POST",
        body: JSON.stringify({ setId }),
      });
    },

    getAttempt(attemptId: string) {
      return request<RemoteAttempt>(
        `/api/attempts/${encodeURIComponent(attemptId)}`,
      );
    },

    putAnswer(attemptId: string, answer: Answer) {
      return request<RemoteAttempt>(
        `/api/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(answer.taskId)}`,
        {
          method: "PUT",
          body: JSON.stringify(answer),
        },
      );
    },

    deleteAnswer(attemptId: string, taskId: TaskId) {
      return request<RemoteAttempt>(
        `/api/attempts/${encodeURIComponent(attemptId)}/answers/${encodeURIComponent(taskId)}`,
        { method: "DELETE" },
      );
    },

    submitAttempt(attemptId: string) {
      return request<RemoteResult>(
        `/api/attempts/${encodeURIComponent(attemptId)}/submit`,
        {
          method: "POST",
          body: JSON.stringify({}),
        },
      );
    },

    getResult(attemptId: string) {
      return request<RemoteResult>(
        `/api/attempts/${encodeURIComponent(attemptId)}/result`,
      );
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
