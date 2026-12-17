// Песочница для экспериментов части 3. Сеть и ключ здесь не нужны.
// Запуск: npx tsx src/playground.mts
// Файл не проверяется тестами — меняйте его как угодно.

/** Имитация запроса к серверу: отвечает через `ms` миллисекунд. */
const slowRequest = (name: string, ms: number) =>
  new Promise<string>((resolve) => setTimeout(() => resolve(`погода: ${name}`), ms));

// Прогноз: 1, 5, 4, 2, 3. Сначала синхронный код, затем микрозадача,
// затем таймер на 0 мс и ответ через 100 мс.
// Эксперимент 1. Сначала запишите, в каком порядке появятся строки, потом запустите.
console.log("1: старт");
setTimeout(() => console.log("2: таймер на 0 мс"), 0);
const first = slowRequest("Казань", 100).then((answer) => console.log("3: ответ сервера —", answer));
Promise.resolve().then(() => console.log("4: микрозадача"));
console.log("5: конец синхронного кода");

// Ждём окончания первого эксперимента, чтобы строки не перемешались.
await first;

// Прогноз: 900 мс против 300 мс. Параллельно запросы займут примерно втрое меньше времени.
// Эксперимент 2. Три запроса по 300 мс по очереди и параллельно: сравните время.
const names = ["Москва", "Казань", "Владивосток"];

let started = performance.now();
for (const name of names) {
  await slowRequest(name, 300);
}
console.log(`по очереди: ${Math.round(performance.now() - started)} мс`);

started = performance.now();
await Promise.all(names.map((name) => slowRequest(name, 300)));
console.log(`параллельно: ${Math.round(performance.now() - started)} мс`);
// Первый запуск подтвердил порядок 1, 5, 4, 2, 3. Замеры 939 и 313 мс дали ускорение в 3 раза.

import { besideArt, ChartFormatter, coloredWeatherArt } from "./formatters.mts";
import { groupByDay } from "./forecast.mts";
import { SAMPLE } from "./sample.mts";

const kazan = SAMPLE[1];
console.log(new ChartFormatter().format({ city: kazan.city, days: groupByDay(kazan.forecast) }));
console.log(besideArt(coloredWeatherArt(800), ["Казань, RU", "ясно"]));
console.log(besideArt(coloredWeatherArt(500), ["Казань, RU", "дождь"]));
