import { useState, type FormEvent } from "react";
import { DEFAULT_API_URL } from "../connection";

export type ConnectionInput = {
  apiUrl: string;
  accessCode: string;
};

type ConnectionScreenProps = {
  connecting: boolean;
  error: string | null;
  onConnect: (input: ConnectionInput) => void;
};

export function ConnectionScreen({
  connecting,
  error,
  onConnect,
}: ConnectionScreenProps) {
  const [apiUrl, setApiUrl] = useState(DEFAULT_API_URL);
  const [accessCode, setAccessCode] = useState("");

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onConnect({ apiUrl, accessCode });
  };

  return (
    <main>
      <header>
        <h1>Тренажёр</h1>
        <p>Подключение к учебному серверу</p>
      </header>

      <form className="connection-form" onSubmit={handleSubmit}>
        <label>
          Адрес API
          <input
            type="text"
            value={apiUrl}
            onChange={(event) => setApiUrl(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        <label>
          Код доступа
          <input
            type="text"
            value={accessCode}
            onChange={(event) => setAccessCode(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        </label>

        {error && (
          <div className="request-error" role="alert">
            <p>{error}</p>
          </div>
        )}

        <button type="submit" disabled={connecting}>
          {connecting ? "Подключение..." : "Подключиться"}
        </button>
      </form>

      <p className="muted">
        Локальный учебный сервер: <code>http://localhost:3001</code>, код{" "}
        <code>DEMO-A6</code>. Адрес можно изменить здесь без пересборки проекта.
      </p>
    </main>
  );
}
