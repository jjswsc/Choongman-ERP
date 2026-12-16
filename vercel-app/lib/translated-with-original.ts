export function shouldShowTranslatedOriginal(original: string, translated: string): boolean {
  const src = String(original || "").trim()
  const tr = String(translated || "").trim()
  return Boolean(src) && Boolean(tr) && tr !== src
}
