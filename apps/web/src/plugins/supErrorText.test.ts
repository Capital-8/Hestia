import { describe, expect, it } from 'vitest';
import { I18N, type Lang } from '../editor/i18n.ts';
import { prepareSubmission } from './catalogSubmit.ts';
import { packageErrorDetail } from './supErrorText.ts';

const LANGS: readonly Lang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];
const CODIGOS = [
  'not_zip', 'zip64', 'encrypted', 'method', 'too_many_files', 'too_big_total', 'too_big_file', 'ratio',
  'bad_path', 'duplicate', 'corrupt', 'crc', 'manifest_big', 'manifest_json', 'manifest_field', 'entry_missing', 'unexpected',
] as const;

describe('erro de pacote inválido: detalhe pelo código nos 7 idiomas', () => {
  it('pacote que não é ZIP devolve o código estável `not_zip`, não a frase em português', async () => {
    const r = await prepareSubmission(new TextEncoder().encode('nao e zip'), 'x.hestiapkg');
    expect(r).toMatchObject({ ok: false, code: 'not_zip' });
  });

  it('o detalhe de `not_zip` é traduzido nos 7 idiomas e não fica em português fora do PT', () => {
    const dic = (lang: Lang): Record<string, string> => I18N[lang] as unknown as Record<string, string>;
    for (const lang of LANGS) {
      const t = (k: keyof typeof I18N.pt) => dic(lang)[k] ?? String(k);
      const texto = packageErrorDetail(t, 'not_zip', 'não é um arquivo ZIP');
      expect(texto, lang).toBe(dic(lang).sup_err_not_zip);
      expect(texto.trim().length, lang).toBeGreaterThan(5);
      if (lang !== 'pt') expect(/não é um arquivo ZIP/i.test(texto), lang).toBe(false);
    }
    expect(packageErrorDetail((k) => (I18N.en as unknown as Record<string, string>)[k] ?? String(k), 'not_zip')).toBe('The file is not a valid ZIP package.');
  });

  it('todos os códigos de pacote/zip têm chave nos 7 idiomas', () => {
    const ph = (s: string): string => (s.match(/\{[a-zA-Z0-9_]+\}/g) ?? []).sort().join(',');
    for (const lang of LANGS) {
      const dic = I18N[lang] as unknown as Record<string, string>;
      for (const code of CODIGOS) {
        const key = `sup_err_${code}`;
        expect(dic[key]?.trim(), `${lang}.${key}`).toBeTruthy();
        expect(ph(dic[key]!), `${lang}.${key}`).toBe(ph((I18N.pt as unknown as Record<string, string>)[key]!));
      }
    }
  });
});
