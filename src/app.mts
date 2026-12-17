// Часть 5. Консольное приложение: разбор команд и их выполнение.
import { loadMany } from "./api.mts";
import { describeError } from "./errors.mts";
import { addCity, cityLabel, rankByTemperature, removeCity, sameCity, summarize } from "./forecast.mts";
import { CompactFormatter, DetailedFormatter, formatCard, formatCurrent } from "./formatters.mts";
import type { City, CityWeather, Command, TemperatureUnit, WeatherProvider } from "./types.mts";
import { assertNever, formatTemperature, parseCoordinates } from "./units.mts";

/** Сколько дней показывает `forecast` без аргумента. */
export const DEFAULT_DAYS = 3;
/** Бесплатный прогноз OpenWeather — на 5 дней. */
export const MAX_DAYS = 5;

export const EMPTY_LIST_TEXT = "Список пуст. Добавьте город: add Москва";

export const HELP_TEXT = [
  "Команды:",
  "  add <город>       добавить город в список",
  "  remove <город>    убрать город из списка",
  "  list              показать список городов",
  "  show              погода сейчас во всех городах списка",
  "  rain              число дождливых дней в прогнозе по каждому городу",
  "  top               рейтинг городов списка: где сейчас теплее",
  "  forecast [дней]   краткий прогноз по всем городам (1–5 дней, по умолчанию 3)",
  "  city <город>      погода сейчас и подробный прогноз для любого города",
  "  at <шир> <долг>   то же по координатам",
  "  units c|f         градусы Цельсия или Фаренгейта",
  "  help              эта справка",
  "  exit              выход",
].join("\n");

/**
 * Разбирает строку, введённую пользователем, в команду.
 * Чистая функция: ничего не печатает и никуда не ходит.
 *
 * Правила:
 *   - пробелы по краям и повторные пробелы между словами не важны;
 *   - первое слово — имя команды, регистр не важен ("ADD" то же, что "add");
 *   - всё остальное — аргумент; у городов он может состоять из нескольких
 *     слов: "add Нижний Новгород" → name: "Нижний Новгород".
 *
 *   ""                 → { type: "empty" }
 *   "add Москва"       → { type: "add", name: "Москва" }
 *   "remove Москва"    → { type: "remove", name: "Москва" }
 *   "city Казань"      → { type: "city", name: "Казань" }
 *   "add" (и remove, city без аргумента) → { type: "invalid", message: "..." }
 *   "forecast"         → { type: "forecast", days: DEFAULT_DAYS }
 *   "forecast 5"       → { type: "forecast", days: 5 }
 *   "forecast 0", "forecast 6", "forecast 2.5", "forecast abc" → { type: "invalid", message: "..." }
 *   "units c" / "units celsius"     → { type: "units", unit: "celsius" }
 *   "units f" / "units fahrenheit"  → { type: "units", unit: "fahrenheit" }
 *   "units", "units k"              → { type: "invalid", message: "..." }
 *   "at 55.75 37.62"   → { type: "at", coordinates: [55.75, 37.62] }  (parseCoordinates из части 1)
 *   "at 95 10", "at 55.75", "at a b" → { type: "invalid", message: "..." }
 *   "list", "show", "top", "help", "exit" → { type: "list" } и т. д.
 *   всё остальное      → { type: "unknown", input: <строка без пробелов по краям> }
 *
 * Текст message придумайте сами: он должен подсказывать, как написать команду правильно.
 *
 * Подсказка: line.trim().split(" ").filter((part) => part !== "").
 */
export function parseCommand(line: string): Command {
  const input = line.trim();
  if (!input) return { type: "empty" };
  const [word, ...args] = input.split(/\s+/);
  const type = word.toLowerCase();
  const name = args.join(" ");
  switch (type) {
    case "add":
    case "remove":
    case "city":
      return name ? { type, name } : { type: "invalid", message: "Укажите город: " + type + " Москва" };
    case "forecast": {
      const days = name ? Number(name) : DEFAULT_DAYS;
      return Number.isInteger(days) && days >= 1 && days <= MAX_DAYS
        ? { type, days }
        : { type: "invalid", message: "Укажите целое число дней от 1 до 5: forecast 3" };
    }
    case "at": {
      const coordinates = args.length === 2 ? parseCoordinates(args[0], args[1]) : undefined;
      return coordinates
        ? { type, coordinates }
        : { type: "invalid", message: "Укажите широту и долготу: at 55.75 37.62" };
    }
    case "units":
      switch (name.toLowerCase()) {
        case "c":
        case "celsius":
          return { type, unit: "celsius" };
        case "f":
        case "fahrenheit":
          return { type, unit: "fahrenheit" };
        default:
          return { type: "invalid", message: "Введите units c или units f" };
      }
    case "list":
    case "show":
    case "rain":
    case "top":
    case "help":
    case "exit":
      return { type };
    default:
      return { type: "unknown", input };
  }
}

/**
 * Состояние программы и выполнение команд.
 * Класс ничего не печатает: `execute` ВОЗВРАЩАЕТ текст ответа, а печатает
 * его main.mts. Благодаря этому приложение можно проверить тестами.
 */
export class WeatherApp {
  private items: City[];
  private scale: TemperatureUnit = "celsius";

  /**
   * @param provider источник данных — приложению неважно, сеть это или образец
   * @param cities   города, сохранённые с прошлого запуска
   */
  constructor(
    private readonly provider: WeatherProvider,
    cities: readonly City[] = [],
  ) {
    this.items = [...cities];
  }

  /** Копия списка городов: изменить внутренний массив снаружи нельзя. */
  get cities(): City[] {
    return [...this.items];
  }

  /** Текущие единицы температуры. */
  get unit(): TemperatureUnit {
    return this.scale;
  }

  /**
   * Выполняет команду и возвращает текст ответа. Никогда не отклоняется:
   * любую ошибку источника превращает в текст через describeError.
   *
   * Сделайте `switch (command.type)` с `assertNever(command)` в `default`,
   * а каждую команду вынесите в приватный метод.
   *
   *   add      найти город (provider.findCity) и добавить в список (addCity из части 2):
   *              "Добавлен: Москва, RU"
   *              "Уже в списке: Москва, RU"       — если такой город уже есть (sameCity)
   *              текст describeError(error)       — если поиск не удался
   *   remove   убрать город по названию (removeCity):
   *              "Удалён: Москва"                 — название как в списке
   *              "Нет в списке: <что ввели>"
   *   list     нумерованный список подписей (cityLabel), по строке на город:
   *              "1. Москва, RU"
   *              пустой список → EMPTY_LIST_TEXT
   *   show     погода сейчас по ВСЕМ городам списка, параллельно
   *            (loadMany из части 3 + provider.getCurrent), по строке на город:
   *              "<cityLabel>: <formatCurrent(…, единицы)>"
   *              "<cityLabel>: <describeError(error)>"   — для города с ошибкой
   *              пустой список → EMPTY_LIST_TEXT
   *   top      текущая погода по всем городам, затем rankByTemperature (часть 2):
   *              "1. Владивосток  +7 °C"          — номер, название, два пробела, температура
   *            Города с ошибкой — после рейтинга: "<название>: <describeError>".
   *              пустой список → EMPTY_LIST_TEXT
   *   forecast прогноз по всем городам списка, параллельно (loadMany + provider.getForecast).
   *            От каждого прогноза берутся первые command.days дней, вид — CompactFormatter.
   *            Блоки городов разделяются пустой строкой ("\n\n").
   *            Для города с ошибкой вместо блока — "<cityLabel>: <describeError>".
   *              пустой список → EMPTY_LIST_TEXT
   *   city     найти город; в список он НЕ добавляется. Текущую погоду и прогноз
   *            запросите ОДНОВРЕМЕННО (Promise.all). Ответ:
   *              <formatCard(город, текущая погода, единицы)>
   *              (пустая строка)
   *              <DetailedFormatter: все дни прогноза>
   *            Любая ошибка → describeError.
   *   at       то же по координатам. Город соберите сами:
   *              { name: "55.75, 37.62", latitude: 55.75, longitude: 37.62 }
   *   units    запомнить единицы: "Единицы: °C" или "Единицы: °F".
   *            Они действуют на все следующие show, top, forecast, city, at.
   *   help     HELP_TEXT
   *   exit     "До встречи!"
   *   empty    ""  (пустая строка)
   *   invalid  command.message
   *   unknown  "Неизвестная команда: <input>. Список команд: help"
   */
  async execute(command: Command): Promise<string> {
    try {
      switch (command.type) {
        case "add":
          return await this.add(command.name);
        case "remove":
          return this.remove(command.name);
        case "list":
          return this.list();
        case "show":
          return await this.show();
        case "rain":
          return await this.rain();
        case "top":
          return await this.top();
        case "forecast":
          return await this.forecast(command.days);
        case "city":
          return await this.details(await this.provider.findCity(command.name));
        case "at":
          return await this.at(...command.coordinates);
        case "units":
          return this.units(command.unit);
        case "help":
          return HELP_TEXT;
        case "exit":
          return "До встречи!";
        case "empty":
          return "";
        case "invalid":
          return command.message;
        case "unknown":
          return "Неизвестная команда: " + command.input + ". Список команд: help";
        default:
          return assertNever(command);
      }
    } catch (error) {
      return describeError(error);
    }
  }

  private async add(name: string) {
    const city = await this.provider.findCity(name);
    if (this.items.some((c) => sameCity(c, city))) return "Уже в списке: " + cityLabel(city);
    this.items = addCity(this.items, city);
    return "Добавлен: " + cityLabel(city);
  }
  private remove(name: string) {
    const found = this.items.find((c) => c.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!found) return "Нет в списке: " + name;
    this.items = removeCity(this.items, name);
    return "Удалён: " + found.name;
  }
  private list() {
    return this.items.map((c, i) => i + 1 + ". " + cityLabel(c)).join("\n") || EMPTY_LIST_TEXT;
  }
  private async show() {
    const results = await loadMany(this.items, (c) => this.provider.getCurrent(c));
    return (
      results
        .map(
          (r) =>
            cityLabel(r.city) +
            ": " +
            (r.status === "ok" ? formatCurrent(r.value, this.unit) : describeError(r.error)),
        )
        .join("\n") || EMPTY_LIST_TEXT
    );
  }
  private async top() {
    const results = await loadMany(this.items, (c) => this.provider.getCurrent(c));
    const ok: CityWeather[] = [];
    const errors: string[] = [];
    for (const r of results) {
      if (r.status === "ok") ok.push({ city: r.city, current: r.value });
      else errors.push(r.city.name + ": " + describeError(r.error));
    }
    const lines = rankByTemperature(ok).map(
      (r, i) => i + 1 + ". " + r.city.name + "  " + formatTemperature(r.current.temperature, this.unit),
    );
    return [...lines, ...errors].join("\n") || EMPTY_LIST_TEXT;
  }
  private async rain() {
    const results = await loadMany(this.items, (city) => this.provider.getForecast(city));
    return (
      results
        .map((r) => {
          const label = cityLabel(r.city) + ": ";
          if (r.status === "error") return label + describeError(r.error);
          return label + "дождливых дней: " + (summarize(r.value)?.rainyDays ?? 0);
        })
        .join("\n") || EMPTY_LIST_TEXT
    );
  }
  private async forecast(days: number) {
    const results = await loadMany(this.items, (c) => this.provider.getForecast(c));
    const formatter = new CompactFormatter(this.unit);
    return (
      results
        .map((r) =>
          r.status === "ok"
            ? formatter.format({ city: r.city, days: r.value.slice(0, days) })
            : cityLabel(r.city) + ": " + describeError(r.error),
        )
        .join("\n\n") || EMPTY_LIST_TEXT
    );
  }
  private async details(city: City) {
    const [current, days] = await Promise.all([
      this.provider.getCurrent(city),
      this.provider.getForecast(city),
    ]);
    return (
      formatCard(city, current, this.unit) + "\n\n" + new DetailedFormatter(this.unit).format({ city, days })
    );
  }
  private at(latitude: number, longitude: number) {
    return this.details({ name: latitude + ", " + longitude, latitude, longitude });
  }
  private units(unit: TemperatureUnit) {
    this.scale = unit;
    return unit === "celsius" ? "Единицы: °C" : "Единицы: °F";
  }
}
