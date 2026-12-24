// D3 (etapa D): auditoría de solo lectura de las funciones con año inferido.
//
// Describe la evidencia por función que ya publica la fuente (día y mes
// estructurados, título y descripción que repiten la fecha y la hora, cartelera
// vigente y completa) para la revisión editorial. No emite
// `active_upcoming_listing`, no cambia `date_status` ni el método de inferencia
// y no concede elegibilidad: el extractor técnico no puede afirmar por sí solo
// que una función próxima está anunciada (véase AGENTS.md).

import { hypothesizeDate } from './date-hypothesis.mjs';
import { normalizeText } from './event-normalization.mjs';

const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const LISTING_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** ¿El texto menciona el día y mes indicados («8 de diciembre», «8 diciembre»)? */
export function mentionsDayMonth(text, day, month) {
  const name = MONTHS[month - 1];
  if (!name || !Number.isInteger(day)) return false;
  return new RegExp(`(?:^|\\D)0?${day}\\s+(?:de\\s+)?${name}\\b`).test(normalizeText(text));
}

/** ¿El texto menciona la hora indicada («20:00», «20.00 hrs»)? */
export function mentionsTime(text, time) {
  const m = String(time ?? '').match(/^(\d{1,2}):(\d{2})/);
  if (!m) return false;
  return new RegExp(`(?:^|\\D)0?${Number(m[1])}[:.]${m[2]}(?:\\D|$)`).test(String(text ?? ''));
}

/** Años de cuatro cifras en el texto. Pueden ser ajenos a la función (promociones), por eso solo piden revisión. */
const explicitYears = text => [...new Set((String(text ?? '').match(/\b20\d{2}\b/g) ?? []).map(Number))];

/**
 * @param {any} event evento de Comedy Pass tal como lo descubre el extractor
 * @param {{ generatedAt?: string, coverage?: any }} listing
 */
export function auditInferredYear(event, listing, now = new Date()) {
  const day = event?.date?.day;
  const month = event?.date?.month;
  const generated = Date.parse(listing?.generatedAt ?? '');
  const currentListing = Boolean(listing?.coverage?.paginationComplete) && Number.isFinite(generated) && now.getTime() - generated >= 0 && now.getTime() - generated < LISTING_MAX_AGE_MS;
  const hypothesis = hypothesizeDate({ day, month, currentListing }, now);
  const years = explicitYears(`${event?.name ?? ''} ${event?.description ?? ''}`);
  const checks = {
    structuredDayMonth: Number.isInteger(day) && Number.isInteger(month) && event?.date?.year == null,
    titleDayMonth: mentionsDayMonth(event?.name, day, month),
    titleTime: mentionsTime(event?.name, event?.eventTime),
    descriptionDayMonth: mentionsDayMonth(event?.description, day, month),
    descriptionTime: mentionsTime(event?.description, event?.eventTime),
    currentCompleteListing: currentListing,
    futureNextOccurrence: hypothesis.status === 'inferred',
  };
  const yearConflict = hypothesis.date && years.length > 0 && !years.includes(Number(hypothesis.date.slice(0, 4)));
  const perPerformance = checks.structuredDayMonth && checks.titleDayMonth && checks.titleTime && checks.descriptionDayMonth && checks.currentCompleteListing && checks.futureNextOccurrence;
  return {
    title: event?.name ?? null,
    hypothesis: hypothesis.date,
    explicitYears: years,
    checks,
    classification: yearConflict ? 'anio_mencionado_distinto_revisar' : perPerformance ? 'evidencia_por_funcion_para_revision' : 'evidencia_insuficiente',
  };
}
