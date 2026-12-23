import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ler = (rel: string): string => readFileSync(path.join(RAIZ, rel), 'utf8');

describe('programa de mesa: checkout limpo compila', () => {
  it('abrir_url_externa não é pub (o #[tauri::command] não gera macro duplicada)', () => {
    const lib = ler('desktop/src-tauri/src/lib.rs');
    expect(lib).not.toMatch(/pub\s+fn\s+abrir_url_externa\b/);
    expect(lib).toMatch(/#\[tauri::command\]\s*\r?\n\s*fn\s+abrir_url_externa\b/);
  });

  it('resources/hdri-galeria existe no checkout limpo para o padrão de recursos', () => {
    const dir = path.join(RAIZ, 'desktop', 'src-tauri', 'resources', 'hdri-galeria');
    expect(existsSync(dir)).toBe(true);
    expect(readdirSync(dir).length).toBeGreaterThan(0);
    const conf = JSON.parse(ler('desktop/src-tauri/tauri.conf.json')) as { bundle?: { resources?: string[] } };
    expect(conf.bundle?.resources).toContain('resources/hdri-galeria/*');
  });
});
