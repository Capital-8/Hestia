/**
 * Varredura de QUANTITATIVOS com vão de forma (ficha EV-4): para cada par forma × parede do harness da EV-1 mede o que o
 * quantitativo diz do vão e do volume removido, comparando o projeto COM o vão com o MESMO projeto sem a abertura. NÃO corrige
 * produto: só grava a tabela de veredito no golden `tests/golden/varredura-quant.json`.
 *
 * - `openingsArea` deve ser a ÁREA do contorno nas paredes em que o furo corta (`reta`, `curva ±1` e `inclinada` RETA), dentro
 *   de 1e-9 relativo;
 * - `volume(sem) − volume(com)` deve ser `Σ removido − Σ retornos` (como no quantitativo da parede curva);
 * - só na curva INCLINADA o vão não segue por contorno (rota retangular): os números são registrados, sem veredito.
 *
 * Roda só em `npm run test:wasm` (`KERNEL_WASM_PATH=$PWD/packages/geom/assets/geom_wasm.wasm`); sem as exportações, a suíte é pulada.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ProjectStore, type Project } from '@hestia/model';
import {
  areaPerimetroDoContorno, camadaFurada, clienteFuroContorno, definirClienteFuroContorno, instalarClienteFuroReal, quantifyLevel, resolveLevel,
  type ClienteFuroContorno,
} from '../packages/engine/src/index.ts';
import { clearWallLayerCache } from '../packages/render/src/index.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';
import {
  compararComGolden, FORMAS_VARREDURA, PAREDES_VARREDURA, projetoVarredura, type CelulaGolden, type FormaVarredura, type ParedeVarredura,
} from './helpers/varreduraFuro.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const temExportacoes = ((): boolean => {
  if (!bytes) return false;
  try {
    const n = WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(bytes))).map((e) => e.name);
    return ['furo_prisma_furar', 'furo_retorno_vao', 'furo_prisma_furar_curvo', 'furo_retorno_vao_curvo'].every((x) => n.includes(x));
  } catch {
    return false;
  }
})();

const FORMAS = [
  'meia-lua', 'arco abatido', 'ogival', 'círculo', 'empena', 'ferradura', 'trapézio (topo menor)', 'polígono côncavo (L)',
] as const;
const PAREDES = ['reta', 'curva +1', 'curva -1', 'inclinada +10', 'curva +1 inclinada +10'] as const;

type VereditoQuant = 'OK' | 'DIVERGE' | 'ERRO';

/** Célula do golden de quantitativos: números a 9 casas; campos ausentes quando a célula vira `ERRO`. */
interface CelulaQuant extends CelulaGolden {
  veredito: VereditoQuant;
  inclinada: boolean;
  cortou?: boolean;
  areaContorno?: number;
  areaRetangulo?: number;
  openingsArea?: number;
  razaoArea?: number;
  areaDifRel?: number;
  volumeSem?: number;
  volumeCom?: number;
  volumeDesconto?: number;
  volumeEsperado?: number;
  volumeDifRel?: number;
  detalhe?: string;
}

const achar = <T extends { nome: string }>(lista: readonly T[], nome: string): T => {
  const x = lista.find((c) => c.nome === nome);
  if (!x) throw new Error(`varredura sem "${nome}"`);
  return x;
};

const ehInclinada = (parede: string): boolean => parede.includes('inclinada');

/** Mesmo projeto, sem o vão `o_forma` (a referência do volume "sem abertura"). */
function semVao(com: Project): Project {
  const s = new ProjectStore(structuredClone(com));
  s.exec({ type: 'deleteElements', ids: ['o_forma'] });
  return s.project;
}

const quant = (p: Project) => quantifyLevel(p, resolveLevel(p, 'lv_0')).walls[0]!;

const difRelativa = (a: number, b: number): number => Math.abs(a - b) / Math.max(Math.abs(b), 1e-12);

/**
 * Avalia UMA célula (forma × parede). Nunca lança: exceção vira `ERRO` com a mensagem. Só na curva inclinada o vão não corta
 * por contorno (rota retangular), então área e volume são só registrados; nas demais, área do contorno e volume removido são exigidos.
 */
function avaliarQuant(forma: FormaVarredura, parede: ParedeVarredura): CelulaQuant {
  const inclinada = ehInclinada(parede.nome);
  try {
    const com = projetoVarredura(forma, parede);
    const sem = semVao(com);
    const rw = resolveLevel(com, 'lv_0').walls.w1!;
    const cortou = (rw.furosContorno?.length ?? 0) > 0;
    const qCom = quant(com);
    const qSem = quant(sem);

    const areaContorno = areaPerimetroDoContorno(forma.shape).area;
    const areaRetangulo = forma.shape.width * forma.shape.height;
    const openingsArea = qCom.openingsArea;
    const areaDifRel = difRelativa(openingsArea, areaContorno);

    const removido = rw.layers.reduce((s, l) => s + (camadaFurada(rw, l, l.bands)?.removido ?? 0), 0);
    const retornos = rw.layers.reduce(
      (s, l) => s + (camadaFurada(rw, l, l.bands)?.retornos.reduce((a, r) => a + r.volume, 0) ?? 0),
      0,
    );
    const volumeEsperado = removido - retornos;
    const volumeDesconto = qSem.volume - qCom.volume;
    const volumeDifRel = difRelativa(volumeDesconto, volumeEsperado);

    const celula: CelulaQuant = {
      forma: forma.nome,
      parede: parede.nome,
      veredito: 'OK',
      inclinada,
      cortou,
      areaContorno,
      areaRetangulo,
      openingsArea,
      razaoArea: areaRetangulo > 0 ? openingsArea / areaRetangulo : 0,
      areaDifRel,
      volumeSem: qSem.volume,
      volumeCom: qCom.volume,
      volumeDesconto,
      volumeEsperado,
      volumeDifRel,
    };
    if (inclinada && parede.nome.includes('curva')) return celula;

    const problemas: string[] = [];
    if (areaDifRel > 1e-9) problemas.push(`openingsArea: diferença relativa ${areaDifRel}`);
    if (volumeDifRel > 1e-9) problemas.push(`volume: diferença relativa ${volumeDifRel}`);
    return problemas.length > 0 ? { ...celula, veredito: 'DIVERGE', detalhe: problemas.join('; ') } : celula;
  } catch (e) {
    return {
      forma: forma.nome,
      parede: parede.nome,
      veredito: 'ERRO',
      inclinada,
      detalhe: e instanceof Error ? e.message : String(e),
    };
  }
}

let real: ClienteFuroContorno;

describe.skipIf(!temExportacoes)(`varredura de quantitativos com vão de forma, Rust real (pulado sem as exportações; wasm: ${caminho})`, () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    const r = await instalarClienteFuroReal(bytes as Uint8Array);
    expect(r).toMatchObject({ instalado: true, prisma: true, retorno: true });
    real = clienteFuroContorno()!;
  });
  afterAll(() => {
    definirClienteFuroContorno(null);
    clearWallLayerCache();
  });

  it('a tabela forma × parede grava veredito de área de vão e volume removido no golden', () => {
    expect(real.furarPrisma).toBeTypeOf('function');
    const celulas = FORMAS.flatMap((f) => PAREDES.map((p) => avaliarQuant(achar(FORMAS_VARREDURA, f), achar(PAREDES_VARREDURA, p))));
    expect(celulas).toHaveLength(FORMAS.length * PAREDES.length);
    compararComGolden('varredura-quant.json', celulas);
  });
});
