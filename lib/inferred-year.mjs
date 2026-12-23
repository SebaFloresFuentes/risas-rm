// La condición «año inferido» vive en las notas editoriales; la función de
// publicación y el control de duplicados la leen de ahí (mismo patrón en SQL).
// Límite: solo protege el guardado desde el panel. Una escritura directa a la
// API por un administrador puede borrar la marca; cerrarlo exigiría una migración.
const MARK = /(año inferido|fecha inferida|date.?status.?inferred)/i;
export const INFERRED_NOTE = "año inferido, verificar antes de publicar";

export const hasInferredYear = (notes) => MARK.test(notes ?? "");

/** Devuelve las notas a guardar sin perder una marca que ya existía. */
export function preserveInferredYear(previous, next) {
  if (!hasInferredYear(previous) || hasInferredYear(next)) return next || null;
  return [next, INFERRED_NOTE].filter(Boolean).join("; ");
}
