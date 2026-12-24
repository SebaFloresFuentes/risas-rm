// Hasta verificar el historial privado, no se ingieren fechas hipotéticas.
export function candidateNeedsHistoryCheck(candidate) {
  return String(candidate.editorial_notes ?? "").includes("año inferido");
}
