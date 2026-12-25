/**
 * Ida e volta Hestia → IFC → Hestia dos três modelos de `modelos/`, no JSON canônico do projeto inteiro.
 *
 * O contrato é o registro nativo (`Hestia_Element` / `Hestia_Project`): o projeto volta igual, salvo a lista explícita
 * de exceções (vazia hoje para estes modelos). Também mede o tamanho do IFC e o tempo de exportar/importar contra a
 * linha de base anterior à correção (sem piora acima de 10 %).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { migrateProject, type Project } from '@hestia/model';
import { GerenciadorKernelV2 } from '../../packages/geom/src/kernel/v2/gerenciador.ts';
import { definirGerenciadorDaCortina, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo, definirGerenciadorDoTerreno } from '../../packages/engine/src/index.ts';
import { projectIfcComAvisos } from '../../apps/web/src/editor/ifcExport.ts';
import { importIfc } from '../../packages/io/src/ifcImport/index.ts';

const TS = new Date('2026-01-01T12:00:00Z');

/** Exceções conhecidas da ida e volta (chave do projeto ou `elements.<id>`), cada uma com motivo. */
const EXCECOES_IDA_VOLTA: ReadonlyArray<{ chave: string; motivo: string }> = [];

interface Modelo {
  nome: string;
  arquivo: string;
  /** Linha de base medida antes da correção do registro nativo (bytes, ms de exportação, ms de importação). */
  base: { bytes: number; tExp: number; tImp: number };
}

const MODELOS: Modelo[] = [
  { nome: 'vitrine', arquivo: '../../modelos/casa-vitrine.hestia.json', base: { bytes: 20_710_775, tExp: 2486, tImp: 1289 } },
  { nome: 'estrutural', arquivo: '../../modelos/casa-vitrine-estrutural.hestia.json', base: { bytes: 21_080_203, tExp: 4002, tImp: 2496 } },
  { nome: 'elétrica', arquivo: '../../modelos/casa-vitrine-eletrica.hestia.json', base: { bytes: 68_036_205, tExp: 7723, tImp: 12154 } },
];

let kernelCarregado = false;
async function carregarKernel(): Promise<void> {
  if (kernelCarregado) return;
  kernelCarregado = true;
  const wasm = readFileSync(new URL('../../packages/geom/assets/geom_wasm.wasm', import.meta.url));
  const ger = await GerenciadorKernelV2.dosBytes(wasm);
  for (const definir of [definirGerenciadorDaCortina, definirGerenciadorDoTerreno, definirGerenciadorDaMassa, definirGerenciadorDoGuardaCorpo]) definir(() => ger);
}

/** JSON canônico: chaves ordenadas em todo objeto, `undefined` fora, listas na ordem. */
function canonico(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(canonico);
  if (valor && typeof valor === 'object') {
    if (ArrayBuffer.isView(valor)) return Array.from(valor as unknown as ArrayLike<unknown>).map(canonico);
    const out: Record<string, unknown> = {};
    for (const chave of Object.keys(valor as Record<string, unknown>).sort()) {
      const v = (valor as Record<string, unknown>)[chave];
      if (v !== undefined) out[chave] = canonico(v);
    }
    return out;
  }
  return valor;
}

/** Diferenças entre o projeto original e o reimportado, por chave do topo e por elemento. */
function diferencas(original: Project, voltou: Project): string[] {
  const out: string[] = [];
  const a = canonico(original) as Record<string, unknown>;
  const b = canonico(voltou) as Record<string, unknown>;
  const chaves = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const chave of chaves) {
    if (chave === 'elements') continue;
    if (JSON.stringify(a[chave]) !== JSON.stringify(b[chave])) out.push(chave);
  }
  const ea = original.elements as Record<string, unknown>;
  const eb = voltou.elements as Record<string, unknown>;
  for (const id of new Set([...Object.keys(ea), ...Object.keys(eb)])) {
    if (JSON.stringify(canonico(ea[id])) !== JSON.stringify(canonico(eb[id]))) out.push(`elements.${id}`);
  }
  return out;
}

function lerModelo(arquivo: string): Project {
  return migrateProject(JSON.parse(readFileSync(new URL(arquivo, import.meta.url), 'utf8')));
}

describe.each(MODELOS)('ida e volta completa: $nome', (modelo) => {
  it(
    'projeto canônico inteiro idêntico, salvo exceções declaradas, e sem piora de 10 % em tempo e tamanho',
    async () => {
      await carregarKernel();
      const original = lerModelo(modelo.arquivo);
      const t0 = performance.now();
      const { texto, avisos } = projectIfcComAvisos(original, TS, 'pt');
      const tExp = performance.now() - t0;
      expect(avisos).toEqual([]);
      const t1 = performance.now();
      const { project: voltou, report } = importIfc(texto);
      const tImp = performance.now() - t1;

      const excecoes = new Set(EXCECOES_IDA_VOLTA.map((e) => e.chave));
      const diffs = diferencas(original, voltou).filter((c) => !excecoes.has(c));
      expect(diffs, `diferenças fora da lista de exceções: ${diffs.slice(0, 12).join(', ')}`).toEqual([]);

      // Todos os elementos voltam pelo registro nativo (sem cair no genérico nem na heurística).
      const total = Object.keys(original.elements).length;
      const importados = Object.values(report.imported).reduce((s, n) => s + n, 0);
      expect(importados).toBe(total);
      expect(Object.keys(voltou.elements)).toHaveLength(total);

      // A base de tamanho foi medida sem armadura: o mesmo conteúdo segue no mesmo limite, e as barras (conteúdo novo)
      // têm limite próprio por unidade (mais 2 kB de material e tipos), para o corpo compartilhado por posição não passar a ser repetido.
      const semArmadura = projectIfcComAvisos(original, TS, 'pt', { incluirArmadura: false }).texto.length;
      expect(semArmadura, 'tamanho do IFC sem armadura').toBeLessThanOrEqual(modelo.base.bytes * 1.1);
      const barras = texto.split('=IFCREINFORCINGBAR(').length - 1;
      expect(texto.length - semArmadura, 'bytes acrescentados pela armadura').toBeLessThanOrEqual(2000 + barras * 330);
      expect(tExp, 'tempo de exportação (ms)').toBeLessThanOrEqual(modelo.base.tExp * 1.1);
      expect(tImp, 'tempo de importação (ms)').toBeLessThanOrEqual(modelo.base.tImp * 1.1);
    },
    180_000,
  );
});
