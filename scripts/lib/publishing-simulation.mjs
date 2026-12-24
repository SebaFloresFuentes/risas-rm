// Read-only diagnostic, not an authorization or publication decision.
export function simulatePublishing(candidate, mode, nowChile) {
  if (!['MANUAL', 'HYBRID', 'EXTENDED'].includes(mode)) throw new Error('Modo inválido');
  const notes = candidate.editorial_notes ?? '';
  const missing = ['comedian', 'show', 'event_date', 'event_time', 'venue', 'comuna', 'source_url', 'ticket_url'].filter(key => !String(candidate[key] ?? '').trim());
  const inferred = /año inferido|fecha inferida|date.?status.?inferred/i.test(notes);
  const possibleDuplicate = /posible (duplicado|coincidencia)|possible_match/i.test(notes);
  const past = candidate.event_date && (candidate.event_date < nowChile.date || (candidate.event_date === nowChile.date && candidate.event_time && candidate.event_time.slice(0, 5) <= nowChile.time));
  const reasons = [];
  if (past) reasons.push('funcion_iniciada_o_finalizada');
  if (missing.length) reasons.push('campos_obligatorios_incompletos');
  if (inferred) reasons.push('anio_inferido');
  if (possibleDuplicate) reasons.push('posible_duplicado');
  if (/histor|archivad|rechazad/i.test(notes)) reasons.push('historial_requiere_verificacion');
  if (mode === 'MANUAL') reasons.push('modo_manual');
  else {
    // There is no source authorisation or trusted structured provenance in the
    // verified schema. Absence cannot be converted into an automatic approval.
    reasons.push('fuente_no_autorizada', 'evidencia_estructurada_no_disponible', 'historial_no_evaluado_en_servidor');
  }
  return { classification: past ? 'blocked' : 'review', reasons, missing, inferred, possibleDuplicate };
}

export function santiagoNow(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Santiago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date);
  const value = type => parts.find(p => p.type === type)?.value;
  return { date: `${value('year')}-${value('month')}-${value('day')}`, time: `${value('hour')}:${value('minute')}` };
}
