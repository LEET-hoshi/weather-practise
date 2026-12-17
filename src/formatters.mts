import { styleText } from "node:util";
// Часть 4 (урок 4). Оформление: функция для текущей погоды, абстрактный класс и наследники для прогноза.
import { ART_WIDTH, WEATHER_ART } from "./art.mts";
import { cityLabel, summarize } from "./forecast.mts";
import type { City, CityForecast, CurrentWeather, DayForecast, TemperatureUnit } from "./types.mts";
import { conditionIcon, formatPrecipitation, formatTemperature, formatWind } from "./units.mts";

/**
 * Одна строка о погоде сейчас:
 *   «значок температура (ощущается …), описание, ветер …, влажность … %»
 *
 * formatCurrent({ temperature: 4.2, feelsLike: 1.6, humidity: 87, windSpeed: 4.2, windDegrees: 300,
 *                 conditionId: 804, description: "пасмурно", precipitation: 0 })
 * // "☁ +4 °C (ощущается +2 °C), пасмурно, ветер 4 м/с, СЗ, влажность 87 %"
 *
 * Если за последний час были осадки (precipitation > 0), в конец добавляется
 * «, осадки за час: 0.6 мм». Всё собирается из функций части 1.
 */
export function formatCurrent(current: CurrentWeather, unit: TemperatureUnit = "celsius"): string {
  return conditionIcon(current.conditionId) + " " + weatherLines(current, unit).join(", ");
}

/**
 * Картинка из WEATHER_ART по коду погоды. Группы те же, что в conditionIcon:
 *
 *   200…299 → storm      600…699 → snow       800      → clear
 *   300…399 → drizzle    700…799 → fog        801…899  → clouds
 *   500…599 → rain       всё прочее → unknown
 *
 * weatherArt(800) // WEATHER_ART.clear
 */
export function weatherArt(id: number): readonly string[] {
  switch (Math.floor(id / 100)) {
    case 2:
      return WEATHER_ART.storm;
    case 3:
      return WEATHER_ART.drizzle;
    case 5:
      return WEATHER_ART.rain;
    case 6:
      return WEATHER_ART.snow;
    case 7:
      return WEATHER_ART.fog;
    case 8:
      return id === 800 ? WEATHER_ART.clear : WEATHER_ART.clouds;
    default:
      return WEATHER_ART.unknown;
  }
}

/**
 * Ставит текст справа от картинки. Строка результата номер i:
 *   строка картинки, дополненная пробелами до ART_WIDTH, два пробела, строка текста.
 * Строк столько, сколько в более длинном из двух массивов; недостающая строка
 * считается пустой. Пробелы в конце каждой строки убираются (trimEnd).
 *
 * besideArt([" /\\", "/__\\"], ["Дом"])
 * // " /\\            Дом\n/__\\"
 */
export function besideArt(art: readonly string[], lines: readonly string[]): string {
  return Array.from({ length: Math.max(art.length, lines.length) }, (_, i) =>
    ((art[i] ?? "").padEnd(ART_WIDTH) + "  " + (lines[i] ?? "")).trimEnd(),
  ).join("\n");
}

/**
 * Карточка погоды сейчас: картинка (weatherArt), а справа строки:
 *
 *   Казань, RU                      — cityLabel
 *   +4 °C (ощущается +2 °C)
 *   пасмурно                        — description
 *   ветер 4 м/с, СЗ
 *   влажность 87 %
 *   осадки за час: 0.6 мм           — только если precipitation > 0
 */
export function formatCard(city: City, current: CurrentWeather, unit: TemperatureUnit = "celsius"): string {
  return besideArt(weatherArt(current.conditionId), [cityLabel(city), ...weatherLines(current, unit)]);
}

/**
 * Общий каркас для прогноза: заголовок с названием города, затем по строке
 * на каждый день. Как именно выглядит строка дня, решают наследники.
 */
export abstract class ForecastFormatter {
  constructor(protected readonly unit: TemperatureUnit = "celsius") {}

  /** Строка для одного дня. */
  protected abstract formatDay(day: DayForecast): string;

  /**
   * Текст прогноза: первая строка — cityLabel(city), дальше по строке
   * formatDay на каждый день. Строки соединяются через "\n".
   */
  format(forecast: CityForecast): string {
    return [cityLabel(forecast.city), ...forecast.days.map((day) => this.formatDay(day))].join("\n");
  }
}

/**
 * Краткий вид. Строка дня: «ММ-ДД  мин … макс  описание» (между частями
 * по два пробела; дата без года — date.slice(5)).
 *
 *   Москва, RU
 *   11-14  +1 °C … +5 °C  дождь
 *   11-15  +1 °C … +3 °C  пасмурно
 */
export class CompactFormatter extends ForecastFormatter {
  protected formatDay(day: DayForecast): string {
    return (
      day.date.slice(5) +
      "  " +
      formatTemperature(day.min, this.unit) +
      " … " +
      formatTemperature(day.max, this.unit) +
      "  " +
      day.description
    );
  }
}

/**
 * Подробный вид. Строка дня: «ГГГГ-ММ-ДД: описание, мин … макс, осадки: …».
 * После всех дней — строка сводки (если дней нет, сводки тоже нет).
 *
 *   Москва, RU
 *   2026-11-14: дождь, +1 °C … +5 °C, осадки: 5 мм
 *   2026-11-15: пасмурно, +1 °C … +3 °C, осадки: без осадков
 *   Итого: от +1 °C до +5 °C, осадки: 5 мм, дождливых дней: 1, теплее всего 11-14
 */
export class DetailedFormatter extends ForecastFormatter {
  protected formatDay(day: DayForecast): string {
    return (
      day.date +
      ": " +
      day.description +
      ", " +
      formatTemperature(day.min, this.unit) +
      " … " +
      formatTemperature(day.max, this.unit) +
      ", осадки: " +
      formatPrecipitation(day.precipitation)
    );
  }

  /** Вызывает родительский format через super и дописывает строку «Итого». */
  override format(forecast: CityForecast): string {
    const text = super.format(forecast);
    const summary = summarize(forecast.days);
    if (!summary) return text;
    return (
      text +
      "\nИтого: от " +
      formatTemperature(summary.min, this.unit) +
      " до " +
      formatTemperature(summary.max, this.unit) +
      ", осадки: " +
      formatPrecipitation(summary.totalPrecipitation) +
      ", дождливых дней: " +
      summary.rainyDays +
      ", теплее всего " +
      summary.warmestDate.slice(5)
    );
  }
}

function weatherLines(c: CurrentWeather, unit: TemperatureUnit) {
  const lines = [
    formatTemperature(c.temperature, unit) + " (ощущается " + formatTemperature(c.feelsLike, unit) + ")",
    c.description,
    "ветер " + formatWind(c.windSpeed, c.windDegrees),
    "влажность " + c.humidity + " %",
  ];
  if (c.precipitation > 0) lines.push("осадки за час: " + formatPrecipitation(c.precipitation));
  return lines;
}

export class ChartFormatter extends ForecastFormatter {
  private minimum = 0;
  private width = 1;

  override format(forecast: CityForecast): string {
    const summary = summarize(forecast.days);
    if (summary) {
      this.minimum = summary.min;
      this.width = Math.max(1, Math.round((summary.max - summary.min) * 2));
    }
    return super.format(forecast);
  }

  protected formatDay(day: DayForecast): string {
    const start = Math.round((day.min - this.minimum) * 2);
    const end = Math.round((day.max - this.minimum) * 2);
    const bar = " ".repeat(start) + "█".repeat(Math.max(1, end - start));
    const range = formatTemperature(day.min, this.unit) + " … " + formatTemperature(day.max, this.unit);
    return day.date.slice(5) + "  " + bar.padEnd(this.width) + "  " + range;
  }
}

export function coloredWeatherArt(id: number): string[] {
  const art = weatherArt(id);
  const color =
    art === WEATHER_ART.clear
      ? "yellow"
      : art === WEATHER_ART.rain || art === WEATHER_ART.drizzle
        ? "blue"
        : art === WEATHER_ART.storm
          ? "magenta"
          : art === WEATHER_ART.snow
            ? "cyan"
            : "gray";
  return art.map((line) => styleText(color, line.padEnd(ART_WIDTH)));
}
