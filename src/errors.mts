// Часть 4 (урок 4). Свои классы ошибок.

/**
 * Сервер ответил статусом не из диапазона 2xx.
 *
 *   const error = new HttpError(404, "https://example.com/x");
 *   error.status   // 404
 *   error.url      // "https://example.com/x"
 *   error.message  // "HTTP 404"
 *   error.name     // "HttpError"
 *   error instanceof Error // true
 *
 * Поля `status` и `url` — только для чтения.
 */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
  ) {
    super("HTTP " + status);
    this.name = "HttpError";
  }
}

/**
 * Сервис не нашёл город.
 *
 *   const error = new CityNotFoundError("Qwertyzzz");
 *   error.query    // "Qwertyzzz"
 *   error.message  // "Город «Qwertyzzz» не найден"
 *   error.name     // "CityNotFoundError"
 */
export class CityNotFoundError extends Error {
  constructor(readonly query: string) {
    super("Город «" + query + "» не найден");
    this.name = "CityNotFoundError";
  }
}

/**
 * Превращает пойманную ошибку в понятный пользователю текст.
 * В `catch` ошибка имеет тип `unknown`, поэтому сужайте её через `instanceof`.
 * Порядок проверок важен: от частного к общему.
 *
 *   CityNotFoundError      → её собственное message
 *   HttpError, статус 401  → "API-ключ неверный или ещё не активирован (401)"
 *   HttpError, статус 429  → "Превышен лимит запросов (429)"
 *   HttpError, статус 5xx  → "Сервис погоды недоступен (503)"
 *   HttpError, прочие      → "Запрос отклонён (400)"
 *   TypeError              → "Нет соединения с сервисом погоды"  (так fetch сообщает о сбое сети)
 *   любая другая Error     → её message
 *   не ошибка вовсе        → String(значение)
 */
export function describeError(error: unknown): string {
  if (error instanceof CityNotFoundError) return error.message;
  if (error instanceof HttpError) {
    const { status } = error;
    if (status === 401) return "API-ключ неверный или ещё не активирован (401)";
    if (status === 429) return "Превышен лимит запросов (429)";
    return (
      (status >= 500 && status < 600 ? "Сервис погоды недоступен" : "Запрос отклонён") + " (" + status + ")"
    );
  }
  if (error instanceof TypeError) return "Нет соединения с сервисом погоды";
  return error instanceof Error ? error.message : String(error);
}
