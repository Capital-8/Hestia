import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const ENTRADA = path.join(RAIZ, 'tools', 'arquiteto', 'rodar-pedido.mts');
const BLOQUEADO = /casa-vitrine/i;

function arquivoRegular(caminho: string): boolean {
  try {
    return statSync(caminho).isFile();
  } catch {
    return false;
  }
}

function resolver(origem: string, especificador: string): string | null {
  const candidatos: string[] = [];
  if (especificador.startsWith('.')) {
    const base = path.resolve(path.dirname(origem), especificador);
    candidatos.push(
      base,
      `${base}.ts`,
      `${base}.tsx`,
      `${base}.mts`,
      path.join(base, 'index.ts'),
      path.join(base, 'index.mts'),
    );
  } else {
    const pacote = /^@hestia\/([a-z0-9-]+)$/.exec(especificador)?.[1];
    if (pacote) {
      const base = path.join(RAIZ, 'packages', pacote, 'src', 'index');
      candidatos.push(`${base}.ts`, `${base}.mts`);
    }
  }
  for (const candidato of candidatos) if (arquivoRegular(candidato)) return candidato;
  return null;
}

function especificadores(fonte: string): string[] {
  const saida = new Set<string>();
  const padroes = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ];
  for (const padrao of padroes) {
    for (const achado of fonte.matchAll(padrao)) {
      const especificador = achado[1];
      if (especificador) saida.add(especificador);
    }
  }
  return [...saida];
}

function coletarGrafo(entrada: string): Set<string> {
  const visitados = new Set<string>();
  const fila = [entrada];
  while (fila.length > 0) {
    const atual = fila.pop();
    if (!atual || visitados.has(atual)) continue;
    visitados.add(atual);
    const fonte = readFileSync(atual, 'utf8');
    for (const especificador of especificadores(fonte)) {
      if (BLOQUEADO.test(especificador)) {
        visitados.add(especificador);
        continue;
      }
      const resolvido = resolver(atual, especificador);
      if (resolvido && !visitados.has(resolvido)) fila.push(resolvido);
    }
  }
  return visitados;
}

describe('guarda do teste final do Arquiteto', () => {
  it('rodar-pedido.mts e o que ele importa não referenciam casa-vitrine', () => {
    expect(arquivoRegular(ENTRADA)).toBe(true);
    const grafo = coletarGrafo(ENTRADA);
    expect(grafo.size).toBeGreaterThan(1);
    const ofensores: string[] = [];
    for (const arquivo of grafo) {
      const relativo = path.relative(RAIZ, arquivo);
      if (BLOQUEADO.test(arquivo) || BLOQUEADO.test(relativo)) {
        ofensores.push(`${relativo}: caminho contém referência proibida`);
        continue;
      }
      if (!path.isAbsolute(arquivo)) {
        if (BLOQUEADO.test(arquivo)) ofensores.push(`${relativo}: especificador contém referência proibida`);
        continue;
      }
      const fonte = readFileSync(arquivo, 'utf8');
      if (BLOQUEADO.test(fonte)) ofensores.push(`${relativo}: conteúdo referencia casa-vitrine`);
    }
    expect(ofensores).toEqual([]);
  });
});
