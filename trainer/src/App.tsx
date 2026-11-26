import { useEffect, useRef, useState } from "react";
import {
  countProgress,
  findAnswer,
  findTask,
  isAnswerFilled,
  type Answer,
  type Task,
  type TaskId,
  type TrainingSet,
} from "./domain";
import { TaskCard } from "./components/TaskCard";
import {
  ApiRequestError,
  createAttempt,
  deleteAnswer,
  fetchSet,
  getAttempt,
  getResult,
  putAnswer,
  setDemoFailEnabled,
  submitAttempt,
  toApiMessage,
  type RemoteAttempt,
  type RemoteResult,
  type RemoteResultItem,
} from "./api";
import {
  readAttemptId,
  removeAttemptId,
  writeAttemptId,
} from "./draftStorage";

const TRAINING_SET_ID = "web-basics";

type LoadState =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "missing"; message: string }
  | { kind: "error"; message: string };

type SaveAction = "save" | "clear";

type SaveState =
  | { kind: "idle" }
  | { kind: "saving"; taskId: TaskId; action: SaveAction }
  | { kind: "saved"; taskId: TaskId; action: SaveAction }
  | { kind: "error"; taskId: TaskId; action: SaveAction; message: string };

type SubmitState =
  | { kind: "idle" }
  | { kind: "submitting" }
  | { kind: "error"; message: string };

type View = "editing" | "review";

function normalizeAnswer(answer: Answer | undefined): Answer | undefined {
  if (!answer) {
    return undefined;
  }

  if (answer.kind === "short-text") {
    return answer.text.trim() === "" ? undefined : answer;
  }

  return answer.optionId.trim() === "" ? undefined : answer;
}

function answersEqual(
  left: Answer | undefined,
  right: Answer | undefined
): boolean {
  const normalizedLeft = normalizeAnswer(left);
  const normalizedRight = normalizeAnswer(right);

  if (!normalizedLeft || !normalizedRight) {
    return normalizedLeft === normalizedRight;
  }

  if (
    normalizedLeft.kind === "single-choice" &&
    normalizedRight.kind === "single-choice"
  ) {
    return normalizedLeft.optionId === normalizedRight.optionId;
  }

  if (
    normalizedLeft.kind === "short-text" &&
    normalizedRight.kind === "short-text"
  ) {
    return normalizedLeft.text === normalizedRight.text;
  }

  return false;
}

function replaceAnswer(
  answers: readonly Answer[],
  taskId: TaskId,
  next: Answer | undefined
): Answer[] {
  const rest = answers.filter(answer => answer.taskId !== taskId);
  return next ? [...rest, next] : rest;
}

function formatAnswer(task: Task, answer: Answer | undefined): string {
  const normalized = normalizeAnswer(answer);

  if (!normalized) {
    return "Нет ответа";
  }

  if (
    normalized.kind === "single-choice" &&
    task.kind === "single-choice"
  ) {
    const option = task.options.find(item => item.id === normalized.optionId);
    return option ? option.label : normalized.optionId;
  }

  if (normalized.kind === "short-text") {
    return normalized.text;
  }

  return "Нет ответа";
}

function resultStatusLabel(status: RemoteResultItem["status"]): string {
  switch (status) {
    case "correct":
      return "Верно";
    case "incorrect":
      return "Неверно";
    case "unanswered":
      return "Нет ответа";
    case "pending-review":
      return "Ожидает проверки";
  }
}

function scoreLabel(score: number | null, maxScore: number): string {
  return score === null ? "Ожидает проверки" : `${score} / ${maxScore}`;
}

export default function App() {
  const [trainingSet, setTrainingSet] = useState<TrainingSet | null>(null);
  const [attemptId, setAttemptId] = useState<string | null>(null);
  const [attemptStatus, setAttemptStatus] = useState<
    "in-progress" | "submitted"
  >("in-progress");

  const [serverAnswers, setServerAnswers] = useState<Answer[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [currentTaskId, setCurrentTaskId] = useState<TaskId | null>(null);
  const [view, setView] = useState<View>("editing");

  const [loadState, setLoadState] = useState<LoadState>({ kind: "loading" });
  const [saveState, setSaveState] = useState<SaveState>({ kind: "idle" });
  const [submitState, setSubmitState] = useState<SubmitState>({
    kind: "idle",
  });

  const [result, setResult] = useState<RemoteResult | null>(null);
  const [resultError, setResultError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [demoFail, setDemoFail] = useState(false);

  const didLoadRef = useRef(false);

  useEffect(() => {
    setDemoFailEnabled(demoFail);
  }, [demoFail]);

  const applyAttempt = async (
    remoteSet: TrainingSet,
    attempt: RemoteAttempt
  ) => {
    setAttemptId(attempt.id);
    setAttemptStatus(attempt.status);
    setServerAnswers(attempt.answers);
    setAnswers(attempt.answers);
    setView("editing");
    setSaveState({ kind: "idle" });
    setSubmitState({ kind: "idle" });
    setResult(null);
    setResultError(null);

    setCurrentTaskId(previous => {
      if (previous && remoteSet.tasks.some(task => task.id === previous)) {
        return previous;
      }

      const firstUnanswered = remoteSet.tasks.find(
        task => normalizeAnswer(findAnswer(attempt.answers, task.id)) === undefined
      );

      return (firstUnanswered ?? remoteSet.tasks[0])?.id ?? null;
    });

    if (attempt.status === "submitted") {
      try {
        const remoteResult = await getResult(attempt.id);
        setResult(remoteResult);
      } catch (error) {
        setResultError(toApiMessage(error));
      }
    }

    setLoadState({ kind: "ready" });
  };

  const load = async (mode: "restore" | "new") => {
    setLoadState({ kind: "loading" });
    setNotice(null);
    setResult(null);
    setResultError(null);
    setSubmitState({ kind: "idle" });
    setSaveState({ kind: "idle" });
    setView("editing");

    try {
      const remoteSet = await fetchSet(TRAINING_SET_ID);
      setTrainingSet(remoteSet);

      let storedId: string | null = null;

      if (mode === "restore") {
        const stored = readAttemptId();

        if (!stored.ok) {
          setNotice(
            "Не удалось прочитать идентификатор попытки из localStorage. Будет создана новая попытка."
          );
        } else if (stored.value) {
          storedId = stored.value;
        }
      }

      if (storedId) {
        try {
          const attempt = await getAttempt(storedId);
          await applyAttempt(remoteSet, attempt);
          setNotice("Попытка восстановлена с сервера.");
          return;
        } catch (error) {
          if (error instanceof ApiRequestError && error.status === 404) {
            removeAttemptId();
            setAttemptId(null);
            setAttemptStatus("in-progress");
            setAnswers([]);
            setServerAnswers([]);
            setResult(null);
            setLoadState({
              kind: "missing",
              message:
                "Сервер не нашёл сохранённую попытку. Скорее всего, сервер был перезапущен, а попытки хранятся только в памяти. Подтверждённое состояние восстановить нельзя.",
            });
            return;
          }

          throw error;
        }
      }

      const attempt = await createAttempt(TRAINING_SET_ID);
      const stored = writeAttemptId(attempt.id);

      if (!stored.ok) {
        setNotice(
          "Не удалось сохранить идентификатор попытки. После перезагрузки будет создана новая."
        );
      }

      await applyAttempt(remoteSet, attempt);
    } catch (error) {
      setLoadState({ kind: "error", message: toApiMessage(error) });
    }
  };

  useEffect(() => {
    if (didLoadRef.current) {
      return;
    }

    didLoadRef.current = true;
    void load("restore");
    // Загрузка нужна ровно один раз при монтировании.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const tasks = trainingSet?.tasks ?? [];
  const currentIndex = currentTaskId
    ? tasks.findIndex(task => task.id === currentTaskId)
    : -1;
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const currentTask = tasks[safeIndex];
  const currentAnswer = currentTask
    ? findAnswer(answers, currentTask.id)
    : undefined;
  const currentServerAnswer = currentTask
    ? findAnswer(serverAnswers, currentTask.id)
    : undefined;

  const progress = trainingSet
    ? countProgress(trainingSet, answers)
    : { filled: 0, total: 0 };

  const isSaving = saveState.kind === "saving";
  const savingTaskId = isSaving ? saveState.taskId : null;
  const currentDirty = currentTask
    ? !answersEqual(currentAnswer, currentServerAnswer)
    : false;

  const canSaveCurrent = Boolean(
    currentTask &&
      currentAnswer &&
      isAnswerFilled(currentAnswer) &&
      currentDirty &&
      !isSaving &&
      attemptStatus === "in-progress"
  );

  const dirtyTasks = tasks.filter(
    task =>
      !answersEqual(
        findAnswer(answers, task.id),
        findAnswer(serverAnswers, task.id)
      )
  );

  const unfilledTasks = tasks.filter(task => {
    const answer = findAnswer(answers, task.id);
    return !answer || !isAnswerFilled(answer);
  });

  const hasUnsavedChanges = dirtyTasks.length > 0;
  const canSubmit =
    !hasUnsavedChanges &&
    !isSaving &&
    saveState.kind !== "error" &&
    submitState.kind !== "submitting";

  const moveTo = (index: number) => {
    if (index < 0 || index >= tasks.length) {
      return;
    }

    setCurrentTaskId(tasks[index].id);
  };

  const handleAnswerChange = (answer: Answer) => {
    if (attemptStatus !== "in-progress") {
      return;
    }

    setAnswers(previous => {
      const exists = previous.some(item => item.taskId === answer.taskId);
      return exists
        ? previous.map(item =>
            item.taskId === answer.taskId ? answer : item
          )
        : [...previous, answer];
    });

    setSaveState(previous => {
      if (
        previous.kind !== "idle" &&
        previous.taskId === answer.taskId
      ) {
        return { kind: "idle" };
      }

      return previous;
    });
  };

  const performSave = async (taskId: TaskId, answer: Answer) => {
    if (!attemptId) {
      setSaveState({
        kind: "error",
        taskId,
        action: "save",
        message: "Попытка ещё не создана.",
      });
      return;
    }

    setSaveState({ kind: "saving", taskId, action: "save" });

    try {
      const updated = await putAnswer(attemptId, answer);
      setServerAnswers(updated.answers);
      setAnswers(previous => {
        const localNow = findAnswer(previous, taskId);

        if (!answersEqual(localNow, answer)) {
          return previous;
        }

        return replaceAnswer(
          previous,
          taskId,
          findAnswer(updated.answers, taskId)
        );
      });
      setSaveState({ kind: "saved", taskId, action: "save" });
    } catch (error) {
      setSaveState({
        kind: "error",
        taskId,
        action: "save",
        message: toApiMessage(error),
      });
    }
  };

  const performClear = async (taskId: TaskId) => {
    if (!attemptId) {
      setSaveState({
        kind: "error",
        taskId,
        action: "clear",
        message: "Попытка ещё не создана.",
      });
      return;
    }

    setSaveState({ kind: "saving", taskId, action: "clear" });

    try {
      const updated = await deleteAnswer(attemptId, taskId);
      setServerAnswers(updated.answers);
      setAnswers(previous =>
        previous.filter(answer => answer.taskId !== taskId)
      );
      setSaveState({ kind: "saved", taskId, action: "clear" });
    } catch (error) {
      setSaveState({
        kind: "error",
        taskId,
        action: "clear",
        message: toApiMessage(error),
      });
    }
  };

  const handleSaveCurrent = () => {
    if (!currentTask || !currentAnswer || !isAnswerFilled(currentAnswer)) {
      return;
    }

    void performSave(currentTask.id, currentAnswer);
  };

  const handleClear = (taskId: TaskId) => {
    if (attemptStatus !== "in-progress" || isSaving) {
      return;
    }

    const serverAnswer = findAnswer(serverAnswers, taskId);

    if (!serverAnswer) {
      setAnswers(previous =>
        previous.filter(answer => answer.taskId !== taskId)
      );
      setSaveState({ kind: "idle" });
      return;
    }

    void performClear(taskId);
  };

  const retrySave = () => {
    if (saveState.kind !== "error") {
      return;
    }

    if (saveState.action === "save") {
      const answer = findAnswer(answers, saveState.taskId);
      if (answer && isAnswerFilled(answer)) {
        void performSave(saveState.taskId, answer);
      }
      return;
    }

    void performClear(saveState.taskId);
  };

  const handleSubmit = async () => {
    if (!attemptId || submitState.kind === "submitting") {
      return;
    }

    if (isSaving) {
      setSubmitState({
        kind: "error",
        message: "Дождитесь завершения текущего запроса.",
      });
      return;
    }

    if (saveState.kind === "error") {
      setSubmitState({
        kind: "error",
        message:
          "Сначала устраните ошибку сохранения: повторите запрос или измените ответ.",
      });
      return;
    }

    if (hasUnsavedChanges) {
      setSubmitState({
        kind: "error",
        message: "Сначала сохраните изменённые ответы.",
      });
      return;
    }

    if (unfilledTasks.length > 0) {
      const confirmed = window.confirm(
        `Незаполненных заданий: ${unfilledTasks.length}. Отправить попытку?`
      );

      if (!confirmed) {
        return;
      }
    }

    setSubmitState({ kind: "submitting" });

    try {
      const remoteResult = await submitAttempt(attemptId);
      setResult(remoteResult);
      setAttemptStatus("submitted");
      setView("editing");
      setSubmitState({ kind: "idle" });
      setSaveState({ kind: "idle" });
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 409) {
        try {
          const remoteResult = await getResult(attemptId);
          setResult(remoteResult);
          setAttemptStatus("submitted");
          setView("editing");
          setSubmitState({ kind: "idle" });
          return;
        } catch (resultLoadError) {
          setSubmitState({
            kind: "error",
            message: toApiMessage(resultLoadError),
          });
          return;
        }
      }

      setSubmitState({
        kind: "error",
        message: toApiMessage(error),
      });
    }
  };

  const loadResult = async () => {
    if (!attemptId) {
      return;
    }

    setResultError(null);

    try {
      const remoteResult = await getResult(attemptId);
      setResult(remoteResult);
    } catch (error) {
      setResultError(toApiMessage(error));
    }
  };

  const handleNewAttempt = () => {
    void load("new");
  };

  const noticeBanner = notice && (
    <div className="storage-notice" role="status">
      <p>{notice}</p>
      <button type="button" onClick={() => setNotice(null)}>
        Скрыть
      </button>
    </div>
  );

  const demoControls = (
    <details className="demo-controls">
      <summary>Проверка ошибок</summary>
      <label>
        <input
          type="checkbox"
          checked={demoFail}
          onChange={event => setDemoFail(event.target.checked)}
        />{" "}
        Имитировать ошибку сервера (X-Demo-Fail: 1)
      </label>
      <p>
        Включите, затем сохраните ответ или отправьте попытку. После ошибки
        выключите режим и нажмите «Повторить».
      </p>
    </details>
  );

  const renderSaveFeedback = (taskId: TaskId) => {
    if (saveState.kind === "saved" && saveState.taskId === taskId) {
      return (
        <p className="status-ok" role="status">
          {saveState.action === "save"
            ? "Ответ сохранён на сервере."
            : "Ответ удалён с сервера."}
        </p>
      );
    }

    if (saveState.kind === "error" && saveState.taskId === taskId) {
      return (
        <div className="request-error" role="alert">
          <p>
            {saveState.action === "save"
              ? "Не удалось сохранить ответ"
              : "Не удалось удалить ответ"}
            : {saveState.message}
          </p>
          <button type="button" onClick={retrySave} disabled={isSaving}>
            Повторить
          </button>
        </div>
      );
    }

    return null;
  };

  if (loadState.kind === "loading") {
    return (
      <main>
        <header>
          <h1>Тренажёр</h1>
        </header>
        <p role="status">Загрузка модуля и попытки...</p>
      </main>
    );
  }

  if (loadState.kind === "missing") {
    return (
      <main>
        <header>
          <h1>Тренажёр</h1>
        </header>

        <div className="request-error" role="alert">
          <p>{loadState.message}</p>
          <div className="request-actions">
            <button type="button" onClick={() => void load("new")}>
              Начать новую попытку
            </button>
          </div>
        </div>

        {demoControls}
      </main>
    );
  }

  if (loadState.kind === "error" || !trainingSet) {
    const message =
      loadState.kind === "error"
        ? loadState.message
        : "Модуль заданий не получен.";

    return (
      <main>
        <header>
          <h1>Тренажёр</h1>
        </header>

        <div className="request-error" role="alert">
          <p>Не удалось загрузить данные: {message}</p>
          <div className="request-actions">
            <button type="button" onClick={() => void load("restore")}>
              Повторить
            </button>
            <button type="button" onClick={() => void load("new")}>
              Создать новую попытку
            </button>
          </div>
        </div>

        {demoControls}
      </main>
    );
  }

  if (attemptStatus === "submitted") {
    return (
      <main>
        {noticeBanner}

        <header>
          <h1>{trainingSet.title}</h1>
          <p>Попытка завершена</p>
          {attemptId && <p className="muted">Попытка: {attemptId}</p>}
        </header>

        {resultError && !result ? (
          <div className="request-error" role="alert">
            <p>Не удалось получить результат: {resultError}</p>
            <button type="button" onClick={() => void loadResult()}>
              Повторить
            </button>
          </div>
        ) : !result ? (
          <p role="status">Загрузка результата...</p>
        ) : (
          <>
            <section className="result-summary">
              <h2>Результат</h2>
              <p>
                Статус:{" "}
                {result.status === "graded"
                  ? "Проверено"
                  : "Ожидает проверки"}
              </p>
              <p>Баллы: {scoreLabel(result.score, result.maxScore)}</p>
            </section>

            <section>
              <h2>Ответы</h2>

              {result.items.map(item => {
                const task = findTask(trainingSet, item.taskId);
                const answer = findAnswer(serverAnswers, item.taskId);

                return (
                  <article key={item.taskId} className="task-card">
                    <p className="muted">
                      Тема: {task?.topic ?? "—"}
                    </p>
                    <h3>{task?.prompt ?? item.taskId}</h3>
                    {task?.code !== undefined && <pre>{task.code}</pre>}
                    <p>
                      Ваш ответ:{" "}
                      {task ? formatAnswer(task, answer) : "—"}
                    </p>
                    <p className={`result-status result-status--${item.status}`}>
                      {resultStatusLabel(item.status)} ·{" "}
                      {scoreLabel(item.score, item.maxScore)}
                    </p>
                    <p>{item.feedback}</p>
                  </article>
                );
              })}
            </section>
          </>
        )}

        <div className="attempt-actions">
          <button type="button" onClick={handleNewAttempt}>
            Начать новую попытку
          </button>
        </div>

        {demoControls}
      </main>
    );
  }

  if (view === "review") {
    return (
      <main>
        {noticeBanner}

        <header>
          <h1>{trainingSet.title}</h1>
          <p>Проверка ответов</p>
          <p>
            Прогресс: {progress.filled} / {progress.total}
          </p>
          {attemptId && <p className="muted">Попытка: {attemptId}</p>}
        </header>

        {unfilledTasks.length > 0 && (
          <div className="review-warning" role="status">
            <p>Незаполненные задания:</p>
            <ul>
              {unfilledTasks.map(task => (
                <li key={task.id}>{task.prompt}</li>
              ))}
            </ul>
          </div>
        )}

        {hasUnsavedChanges && (
          <div className="request-error" role="alert">
            <p>
              Есть несохранённые изменения. Вернитесь к ответам и сохраните
              их перед отправкой.
            </p>
            <ul>
              {dirtyTasks.map(task => (
                <li key={task.id}>{task.prompt}</li>
              ))}
            </ul>
          </div>
        )}

        <section>
          <h2>Все ответы</h2>

          {tasks.map((task, index) => {
            const answer = findAnswer(answers, task.id);

            return (
              <div key={task.id}>
                <p className="muted">Задание {index + 1}</p>
                <TaskCard
                  task={task}
                  answer={answer}
                  readOnly
                  showClear
                  clearDisabled={isSaving}
                  onClearAnswer={() => handleClear(task.id)}
                />
                {renderSaveFeedback(task.id)}
              </div>
            );
          })}
        </section>

        {submitState.kind === "error" && (
          <div className="request-error" role="alert">
            <p>Не удалось отправить попытку: {submitState.message}</p>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={!canSubmit}
            >
              Повторить
            </button>
          </div>
        )}

        <div className="attempt-actions">
          <button
            type="button"
            onClick={() => void handleSubmit()}
            disabled={!canSubmit}
          >
            {submitState.kind === "submitting"
              ? "Отправка..."
              : "Отправить попытку"}
          </button>
          <button
            type="button"
            onClick={() => setView("editing")}
            disabled={submitState.kind === "submitting"}
          >
            Вернуться к ответам
          </button>
        </div>

        {demoControls}
      </main>
    );
  }

  return (
    <main>
      {noticeBanner}

      <header>
        <h1>{trainingSet.title}</h1>
        <p>
          Задание {safeIndex + 1} / {tasks.length}
        </p>
        <p>
          Прогресс: {progress.filled} / {progress.total}
        </p>
        {attemptId && <p className="muted">Попытка: {attemptId}</p>}
      </header>

      {currentTask ? (
        <>
          <TaskCard
            task={currentTask}
            answer={currentAnswer}
            onAnswerChange={handleAnswerChange}
            onClearAnswer={() => handleClear(currentTask.id)}
            clearDisabled={isSaving}
            readOnly={savingTaskId === currentTask.id}
          />

          <div className="request-actions">
            <button
              type="button"
              onClick={handleSaveCurrent}
              disabled={!canSaveCurrent}
            >
              {savingTaskId === currentTask.id
                ? "Сохранение..."
                : "Сохранить ответ"}
            </button>

            {currentDirty && !isSaving && (
              <span className="status-warning">
                Есть несохранённые изменения
              </span>
            )}

            {!currentDirty &&
              currentAnswer &&
              isAnswerFilled(currentAnswer) && (
                <span className="status-ok">
                  Ответ сохранён на сервере
                </span>
              )}
          </div>

          {renderSaveFeedback(currentTask.id)}
        </>
      ) : (
        <p>Задание не найдено.</p>
      )}

      <div className="attempt-actions">
        <button
          type="button"
          onClick={() => moveTo(safeIndex - 1)}
          disabled={safeIndex === 0}
        >
          Назад
        </button>

        {safeIndex < tasks.length - 1 && (
          <button
            type="button"
            onClick={() => moveTo(safeIndex + 1)}
          >
            Дальше
          </button>
        )}

        <button type="button" onClick={() => setView("review")}>
          Проверить ответы
        </button>
      </div>

      {demoControls}
    </main>
  );
}
