// Contradicción entre el título («26 DE DICIEMBRE 20:00 HRS») y el texto de la
// ficha («26 de Diciembre a las 22:00»). Solo compara pares fecha+hora: la
// apertura de puertas u otras horas sueltas no cuentan.
const MONTHS = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const PAIR = new RegExp(`\\b(\\d{1,2})\\s+(?:de\\s+)?(${MONTHS})(?:\\s+(?:de\\s+)?20\\d{2})?,?\\s+(?:a\\s+las\\s+)?([01]?\\d|2[0-3])[:.]([0-5]\\d)`, "gi");

function pairs(text) {
  return [...String(text ?? "").matchAll(PAIR)].map(([, day, month, hour, minute]) =>
    ({ date: `${Number(day)} de ${month.toLowerCase().replace("setiembre", "septiembre")}`, time: `${hour.padStart(2, "0")}:${minute}` }));
}

export function scheduleConflict(title, description) {
  const [expected, ...others] = pairs(title);
  if (!expected || others.length) return null;
  const stated = pairs(description);
  if (!stated.length || stated.some((pair) => pair.date === expected.date && pair.time === expected.time)) return null;
  return `contradicción de horario: título ${expected.date} ${expected.time}, texto ${stated[0].date} ${stated[0].time}`;
}
