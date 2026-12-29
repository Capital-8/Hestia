import type { Dict } from '../editor/i18n.ts';

/** Tradutor do dicionário ativo (o mesmo de `useT`). */
export type SupTranslate = (key: keyof Dict, args?: Record<string, string | number>) => string;

/**
 * Detalhe legível de erro de pacote a partir do CÓDIGO estável (`not_zip`, `bad_path`, `no_manifest`...): usa a
 * tradução `sup_err_<code>` nos 7 idiomas e só cai na mensagem técnica quando o código é desconhecido.
 */
export function packageErrorDetail(t: SupTranslate, code: string, fallback?: string): string {
  const key = `sup_err_${code}` as keyof Dict;
  const translated = t(key);
  if (translated !== String(key)) return translated;
  return fallback && fallback.length > 0 ? fallback : code;
}
