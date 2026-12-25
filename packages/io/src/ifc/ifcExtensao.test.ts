import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COBERTURA_IFC, type TipoElemento } from './ifcCobertura.ts';
import { CAMPOS_PROJETO, ELEMENTOS_NATIVOS, EXCECOES_ELEMENTOS, EXCECOES_PROJETO, type CampoProjeto } from './ifcExtensao.ts';

/** Chaves declaradas em `export interface Project` do modelo (lidas do texto, para acusar campo novo). */
function chavesDoProjeto(): string[] {
  const texto = readFileSync(new URL('../../../model/src/types.ts', import.meta.url), 'utf8');
  const inicio = texto.indexOf('export interface Project {');
  if (inicio < 0) throw new Error('interface Project não encontrada');
  let i = texto.indexOf('{', inicio);
  let nivel = 0;
  let fim = -1;
  for (; i < texto.length; i++) {
    if (texto[i] === '{') nivel++;
    else if (texto[i] === '}') {
      nivel--;
      if (nivel === 0) {
        fim = i;
        break;
      }
    }
  }
  if (fim < 0) throw new Error('interface Project sem fechamento');
  const corpo = texto
    .slice(inicio, fim + 1)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const chaves: string[] = [];
  for (const linha of corpo.split('\n')) {
    const m = /^ {2}([A-Za-z_$][\w$]*)\??\s*:/.exec(linha);
    if (m) chaves.push(m[1]!);
  }
  return chaves;
}

describe('tabela única da extensão nativa no IFC', () => {
  it('todo tipo de elemento da cobertura está na tabela ou numa exceção explícita com motivo', () => {
    const tipos = Object.keys(COBERTURA_IFC) as TipoElemento[];
    const cobertos = new Set([...Object.keys(ELEMENTOS_NATIVOS), ...Object.keys(EXCECOES_ELEMENTOS)]);
    expect(tipos.filter((k) => !cobertos.has(k))).toEqual([]);
    expect(Object.keys(ELEMENTOS_NATIVOS).filter((k) => !tipos.includes(k as TipoElemento))).toEqual([]);
    for (const [kind, motivo] of Object.entries(EXCECOES_ELEMENTOS)) {
      expect(motivo.trim().length, `exceção ${kind} sem motivo`).toBeGreaterThan(10);
      expect(ELEMENTOS_NATIVOS[kind], `${kind} não pode estar na tabela e nas exceções`).toBeUndefined();
    }
  });

  it('toda chave de Project está na tabela ou numa exceção explícita com motivo', () => {
    const chaves = chavesDoProjeto();
    const cobertas = new Set([...Object.keys(CAMPOS_PROJETO), ...Object.keys(EXCECOES_PROJETO)]);
    expect(chaves.filter((k) => !cobertas.has(k))).toEqual([]);
    expect(Object.keys(CAMPOS_PROJETO).filter((k) => k !== 'modeloRevisao' && !chaves.includes(k))).toEqual([]);
    for (const [chave, motivo] of Object.entries(EXCECOES_PROJETO)) {
      expect(motivo.trim().length, `exceção ${chave} sem motivo`).toBeGreaterThan(10);
      expect((CAMPOS_PROJETO as unknown as Record<string, unknown>)[chave], `${chave} não pode estar na tabela e nas exceções`).toBeUndefined();
    }
  });

  it('a tabela tem todas as entradas tipadas sem chave vazia', () => {
    for (const [chave, campo] of Object.entries(CAMPOS_PROJETO) as Array<[string, CampoProjeto]>) {
      expect(campo.pset.trim(), chave).not.toBe('');
      expect(['json', 'inteiro', 'texto'], chave).toContain(campo.formato);
    }
  });
});
