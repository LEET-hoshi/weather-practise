// Часть 4 (урок 4). Источники данных о погоде.
import { fetchCurrent, fetchForecast, searchCity, withTimeout } from "./api.mts";
import { CityNotFoundError } from "./errors.mts";
import { groupByDay, sameCity, toCurrentWeather } from "./forecast.mts";
import type { SampleEntry } from "./sample.mts";
import type { City, CurrentWeather, DayForecast, WeatherProvider } from "./types.mts";

/**
 * Настоящий источник: ходит в OpenWeather функциями из части 3.
 * Ключ получает в конструкторе и хранит приватно.
 * Каждый запрос ограничен по времени через withTimeout(…, this.timeoutMs).
 */
export class OpenWeatherProvider implements WeatherProvider {
  constructor(
    private readonly apiKey: string,
    private readonly timeoutMs: number = 8000,
  ) {}

  /** searchCity + таймаут; если город не найден — CityNotFoundError(name). */
  async findCity(name: string): Promise<City> {
    const city = await withTimeout(searchCity(name, this.apiKey), this.timeoutMs);
    if (!city) throw new CityNotFoundError(name);
    return city;
  }

  /** fetchCurrent + таймаут. */
  getCurrent(city: City): Promise<CurrentWeather> {
    return withTimeout(fetchCurrent(city, this.apiKey), this.timeoutMs);
  }

  /** fetchForecast + таймаут. */
  getForecast(city: City): Promise<DayForecast[]> {
    return withTimeout(fetchForecast(city, this.apiKey), this.timeoutMs);
  }
}

/**
 * Источник без сети: отдаёт заранее заготовленные данные.
 * Нужен для режима --offline и для тестов.
 *
 *   new FixtureProvider(SAMPLE)
 *
 * Каждая запись образца — это { city, current, forecast }, где current и forecast
 * лежат в «сыром» виде, как их присылает сервис.
 */
export class FixtureProvider implements WeatherProvider {
  constructor(private readonly entries: readonly SampleEntry[]) {}

  /**
   * Ищет город по названию без учёта регистра и пробелов по краям.
   * Не нашёл — CityNotFoundError(name).
   */
  async findCity(name: string): Promise<City> {
    const entry = this.entries.find((e) => e.city.name.trim().toLowerCase() === name.trim().toLowerCase());
    if (!entry) throw new CityNotFoundError(name);
    return entry.city;
  }

  /**
   * Находит запись для города (sameCity) и превращает её current
   * в CurrentWeather функцией toCurrentWeather.
   * Если записи нет — new Error("Нет данных для этого города").
   */
  async getCurrent(city: City): Promise<CurrentWeather> {
    return toCurrentWeather(this.entry(city).current);
  }

  /** То же для прогноза: forecast → groupByDay. */
  async getForecast(city: City): Promise<DayForecast[]> {
    return groupByDay(this.entry(city).forecast);
  }

  private entry(city: City) {
    const entry = this.entries.find((e) => sameCity(e.city, city));
    if (!entry) throw new Error("Нет данных для этого города");
    return entry;
  }
}

/**
 * Кэш поверх любого другого источника (композиция, а не наследование).
 * OpenWeather просит запрашивать погоду для одного места не чаще раза
 * в 10 минут, а у бесплатного ключа есть лимит запросов — кэш решает обе задачи.
 *
 * Требования:
 *   - повторный findCity с тем же названием (без учёта регистра и пробелов
 *     по краям) не обращается к `inner`;
 *   - повторные getCurrent и getForecast для тех же координат не обращаются
 *     к `inner` (у текущей погоды и у прогноза кэши раздельные);
 *   - два одновременных одинаковых запроса дают ОДНО обращение к `inner`:
 *     для этого храните в Map не готовые значения, а промисы;
 *   - ошибки не кэшируются: если промис отклонился, уберите его из Map,
 *     чтобы следующий вызов попробовал снова.
 *
 * Три метода устроены одинаково. Чтобы не писать одно и то же трижды,
 * вынесите общую часть в приватный метод.
 */
export class CachedProvider implements WeatherProvider {
  private readonly cities = new Map<string, Promise<City>>();
  private readonly current = new Map<string, Promise<CurrentWeather>>();
  private readonly forecasts = new Map<string, Promise<DayForecast[]>>();

  constructor(private readonly inner: WeatherProvider) {}

  findCity(name: string): Promise<City> {
    return this.cached(this.cities, name.trim().toLowerCase(), () => this.inner.findCity(name));
  }

  getCurrent(city: City): Promise<CurrentWeather> {
    const key = this.key(city);
    return this.cached(this.current, key, async () => {
      const weather = await this.inner.getCurrent(city);
      // Отсчитываем десять минут от успешной загрузки. Таймер не задерживает выход из CLI.
      setTimeout(() => this.current.delete(key), 10 * 60 * 1000).unref();
      return weather;
    });
  }

  getForecast(city: City): Promise<DayForecast[]> {
    return this.cached(this.forecasts, this.key(city), () => this.inner.getForecast(city));
  }

  private key(city: City) {
    return city.latitude + "," + city.longitude;
  }
  private cached<T>(map: Map<string, Promise<T>>, key: string, load: () => Promise<T>): Promise<T> {
    const existing = map.get(key);
    if (existing) return existing;
    const pending = load().catch((error: unknown) => {
      map.delete(key);
      throw error;
    });
    map.set(key, pending);
    return pending;
  }
}
