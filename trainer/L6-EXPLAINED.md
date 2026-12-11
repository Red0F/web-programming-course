# L6 / A6. Как устроен новый код

Отдельное объяснение к рабочей версии `trainer` после подключения A6. Файл дополняет [README](README.md), но не заменяет его.

## Что нового по сравнению с A5

В A5 адрес API был зашит в исходники, а модуль выбирался по фиксированному `id`. В A6 нужно:

- ввести адрес API и код доступа прямо в работающем интерфейсе;
- получить с сервера список доступных модулей;
- показать только названия и число заданий;
- запустить выбранный модуль;
- передавать код в заголовке `X-Access-Code` каждого запроса;
- продолжать текущую попытку по указателю `currentAttemptId`, который вернул сервер.

Поэтому вместо одной функции `fetchSet()` появился клиент API, который создаётся под конкретную пару «адрес + код».

## Поток данных

```text
ConnectionScreen
  -> App.handleConnect
  -> normalizeApiBaseUrl(address)
  -> createApiClient({ baseUrl, accessCode })
  -> GET /api/available-sets        (X-Access-Code)
  -> список модулей + currentAttemptId
       |
       +-- currentAttemptId есть -> GET /api/attempts/:id -> экран попытки
       |
       +-- currentAttemptId нет  -> экран выбора модуля
                                        |
                                        -> POST /api/attempts { setId }
                                        -> Attempt.tasks -> экран попытки
```

Дальше сохранение ответа, отправка попытки и результат работают через тот же клиент, поэтому код автоматически попадает во все запросы.

## Файлы

| Файл | Роль |
| --- | --- |
| `src/connection.ts` | чистое правило разбора адреса API |
| `src/components/ConnectionScreen.tsx` | форма подключения |
| `src/api.ts` | клиент API и типы ответов |
| `src/App.tsx` | состояние приложения и переходы между экранами |
| `src/connection.test.ts` | тест правила без React |
| `src/App.test.tsx` | тесты экрана подключения и запросов |
| `src/domain.test.ts` | дополнительный тест правил модели |

## 1. `connection.ts`: правило адреса

```ts
export const DEFAULT_API_URL = "http://localhost:3001";

export type NormalizedApiBase =
  | { ok: true; value: string }
  | { ok: false; message: string };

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
      message: "Адрес API записан неверно. Укажите его в виде http://host:port.",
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
```

Что здесь важно:

- функция ничего не знает про React, DOM и сеть — поэтому её легко проверить отдельным тестом;
- `new URL()` отсеивает заведомо неверные адреса;
- отдельная ветка объясняет точку перед портом: `http://192.168.3.201.3001` вместо `http://192.168.3.201:3001`;
- возвращается не готовая строка, а результат «получилось / не получилось». Так вызывающий код обязан обработать ошибку;
- завершающий слэш убирается, чтобы не получить `http://host:3001//api/...`.

## 2. `api.ts`: клиент под конкретное подключение

Главная идея: адрес и код — это данные, введённые пользователем во время работы, а не константы сборки.

```ts
export function createApiClient(config: ApiClientConfig): ApiClient {
  const baseUrl = config.baseUrl.replace(/\/+$/, "");
  const accessCode = config.accessCode.trim();

  async function request<T>(path: string, options: RequestInit = {}) {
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

    const response = await fetch(`${baseUrl}${path}`, { ...options, headers });
    // проверка response.ok и разбор { error: { code, message } }
  }

  return {
    fetchAvailableSets: () => request<AvailableSets>("/api/available-sets"),
    createAttempt: (setId) =>
      request<RemoteAttempt>("/api/attempts", {
        method: "POST",
        body: JSON.stringify({ setId }),
      }),
    // getAttempt, putAnswer, deleteAnswer, submitAttempt, getResult
  };
}
```

Почему фабрика удобнее набора отдельных функций:

- адрес и код хранятся в замыкании и не передаются в каждый вызов;
- невозможно случайно забыть заголовок `X-Access-Code` в одном из запросов;
- при смене сервера создаётся новый клиент, старый просто выбрасывается;
- в тесте можно подменить `fetch` и увидеть настоящие заголовки запроса.

Тип `RemoteAttempt` содержит необязательное поле `tasks`:

```ts
export type RemoteAttempt = {
  id: string;
  setId: string;
  tasks?: Task[];
  status: "in-progress" | "submitted";
  answers: Answer[];
};
```

Для A6 сервер возвращает задания внутри попытки. Клиент берёт их оттуда, а не из `GET /api/sets/:id`, чтобы задания были закреплены за попыткой.

## 3. `ConnectionScreen.tsx`: только форма

```tsx
const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
const [accessCode, setAccessCode] = useState("");

const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
  event.preventDefault();
  onConnect({ apiUrl, accessCode });
};
```

Компонент отвечает только за ввод. Проверка адреса, запрос каталога и обработка ошибок остаются в `App`. Поэтому экран легко переиспользовать и тестировать: он не знает, что происходит с сетью.

Поля подписаны через `<label>`, поэтому в тестах и для скринридера они находятся по имени:

```tsx
screen.getByRole("textbox", { name: /Адрес API/ });
screen.getByRole("textbox", { name: /Код доступа/ });
```

## 4. `App.tsx`: состояния и переходы

Добавлены состояния подключения:

```ts
const [connectedConfig, setConnectedConfig] = useState<ApiClientConfig | null>(null);
const [availableSets, setAvailableSets] = useState<SetSummary[] | null>(null);
const [connectState, setConnectState] = useState<"idle" | "connecting">("idle");
const [connectError, setConnectError] = useState<string | null>(null);
const [catalogError, setCatalogError] = useState<string | null>(null);
const [startingSetId, setStartingSetId] = useState<string | null>(null);

const clientRef = useRef<ApiClient | null>(null);
```

`clientRef` хранит клиент текущего сервера. Он не влияет на отрисовку, поэтому достаточно `useRef`, а не `useState`.

### Подключение

```ts
const handleConnect = async ({ apiUrl, accessCode }: ConnectionInput) => {
  const normalized = normalizeApiBaseUrl(apiUrl);

  if (!normalized.ok) {
    setConnectError(normalized.message);
    return;
  }

  if (accessCode.trim() === "") {
    setConnectError("Введите код доступа.");
    return;
  }

  const client = createApiClient({ baseUrl: normalized.value, accessCode });

  setConnectState("connecting");
  setConnectError(null);

  const catalog = await client.fetchAvailableSets();
  // ...
};
```

Порядок важен:

1. сначала проверяется адрес;
2. потом код;
3. только потом создаётся клиент и уходит запрос.

Поэтому при пустом коде или неверном адресе сеть не трогается вообще.

### Восстановление попытки

```ts
let restored: RemoteAttempt | null = null;
let restoreError: string | null = null;

if (catalog.currentAttemptId) {
  try {
    restored = await client.getAttempt(catalog.currentAttemptId);
  } catch (error) {
    restoreError = `Не удалось восстановить текущую попытку: ${toApiMessage(error)}`;
  }
}
```

Если сервер дал `currentAttemptId`, но прочитать попытку не удалось, приложение показывает ошибку в каталоге. Оно не выдаёт новую пустую попытку за продолжение старой.

### Открытие попытки

```ts
const openAttempt = async (attempt, sets, client) => {
  if (!attempt.tasks || attempt.tasks.length === 0) {
    throw new Error("Сервер не вернул задания выбранного модуля.");
  }

  await applyAttempt(trainingSetFromAttempt(attempt, sets), attempt, client);
};
```

`trainingSetFromAttempt` собирает привычный `TrainingSet` из `Attempt.tasks` и названия модуля:

```ts
function trainingSetFromAttempt(attempt: RemoteAttempt, sets: SetSummary[]): TrainingSet {
  const summary = sets.find(set => set.id === attempt.setId);

  return {
    id: attempt.setId,
    title: summary?.title ?? attempt.setId,
    tasks: attempt.tasks ?? [],
  };
}
```

Дальше работает прежний код ответов, сохранения и результата. Он не знает, откуда взялся `TrainingSet`.

### Запуск выбранного модуля

```ts
const attempt = await client.createAttempt(setId);
await openAttempt(attempt, availableSets, client);
```

В теле запроса уходит `{ setId }`, а код добавляется в заголовок внутри клиента.

### Смена сервера

```ts
const handleChangeServer = () => {
  clientRef.current = null;
  setConnectedConfig(null);
  setAvailableSets(null);
  setConnectError(null);
  setCatalogError(null);
  resetAttemptState();
};
```

`resetAttemptState()` очищает выбранный модуль, ответы, результат и состояние сохранения. Поэтому данные старого сервера не показываются как данные нового.

### Отрисовка

```text
!connectedConfig        -> ConnectionScreen
connectedConfig, !set   -> список доступных модулей
set, status submitted   -> результат
set, view = review      -> проверка ответов
иначе                   -> текущее задание
```

Каждый экран — обычная ветка `return`, без роутера.

## 5. Тесты: три уровня

### Уровень 1. Правило без React

`src/connection.test.ts` проверяет `normalizeApiBaseUrl`:

- пробелы и завершающий слэш;
- путь сервера;
- точку перед портом;
- неверный протокол;
- пустой адрес.

Этот тест не зависит от DOM и сети.

### Уровень 2. Видимое поведение экрана

`src/App.test.tsx`, тест «не отправляет запрос, если код доступа пуст»:

```ts
render(<App />);
await user.click(screen.getByRole("button", { name: "Подключиться" }));

expect(await screen.findByRole("alert")).toHaveTextContent("Введите код доступа");
expect(calls).toHaveLength(0);
```

Здесь проверяется реакция интерфейса и то, что запрос действительно не ушёл.

### Уровень 3. Связь ввода, каталога и попытки

`src/App.test.tsx`, тест «передаёт код в заголовке и запускает выбранный модуль»:

- подменяется глобальный `fetch`;
- вводятся адрес и код;
- проверяется `X-Access-Code` в `GET /api/available-sets`;
- выбирается повышенный модуль;
- проверяется `X-Access-Code` в `POST /api/attempts`;
- проверяется тело `{ setId: "web-advanced" }`;
- проверяется, что на экране появились задания из ответа API.

Почему подменяется именно `fetch`, а не функция клиента: заголовок формируется внутри `createApiClient`. Если подменить клиент целиком, тест перестанет проверять самое важное — что код действительно попадает в HTTP-заголовок.

## Что тесты не проверяют

- реальную доступность сервера преподавателя;
- CORS и сеть;
- полный путь до результата на настоящем сервере;
- корректность чужих ответов API.

Полный путь проверяется вручную: подключение, выбор модуля, ответы, обновление страницы, результат.

## Ручная проверка

1. Запустить сервер из корня репозитория:

   ```sh
   node course/server/server.mjs
   ```

2. Запустить клиент:

   ```sh
   cd trainer
   npm run dev
   ```

3. В интерфейсе ввести `http://localhost:3001` и `DEMO-A6`.
4. Убедиться, что появились два модуля.
5. Запустить модуль, ответить на задание, сохранить ответ.
6. Обновить страницу, снова подключиться и проверить, что попытка продолжилась.
7. Отправить попытку и увидеть результат от сервера.

## Частые ошибки

- **Точка вместо двоеточия.** `http://192.168.3.201.3001` — неверно, `http://192.168.3.201:3001` — верно.
- **Пустой код.** Форма не отправит запрос и покажет сообщение.
- **401.** Код не совпадает с тем, что ждёт сервер.
- **404 на `/api/available-sets`.** Запущен сервер без A6-маршрутов.
- **`localhost` против `127.0.0.1`.** Локальный сервер курса слушает `localhost`; если адрес не открывается, проверь, какой именно хост доступен.
- **Смена сервера.** После «Сменить сервер» нужно заново ввести адрес и код: старые данные намеренно очищаются.
