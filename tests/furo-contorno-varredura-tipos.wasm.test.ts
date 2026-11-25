/**
 * Varredura `forma do vão × tipo de parede × geometria` com o Rust REAL (ficha EV-2). Estende a tabela da EV-1
 * (`varredura-formas.json`) para `wt_alv14`, `wt_alv9`, `wt_ext19`, `wt_dry` e `wt_conc15`, em parede reta, curva e
 * inclinada, e acrescenta a parede reta com perfil de topo (empena). Não corrige produto: cada célula vira golden de
 * regressão em `tests/golden/varredura-tipos.json`. Pareto cortina fica de fora. Roda só em `npm run test:wasm`; sem as
 * exportações (inclusive a estendida do prisma, exigida pelo topo inclinado) a suíte é pulada.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { outline, profileHeightAt, type ProfilePoint, type Project } from '@hestia/model';
import {
  camadaFurada, definirClienteFuroContorno, instalarClienteFuroReal, openingShapeIssues, resolveLevel,
  type ResolvedLayer,
} from '../packages/engine/src/index.ts';
import { carregarFuroQuant } from '../packages/geom/src/index.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';
import {
  FORMAS_VARREDURA, PAREDES_VARREDURA, avaliarCelula, compararComGolden, projetoVarredura,
  type CelulaVarredura, type FormaVarredura, type Veredito,
} from './helpers/varreduraFuro.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const temExportacoes = ((): boolean => {
  if (!bytes) return false;
  try {
    const n = WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(bytes))).map((e) => e.name);
    return ['furo_prisma_furar', 'furo_prisma_furar_ext', 'furo_retorno_vao', 'furo_quant_vao', 'furo_quant_parede'].every((x) => n.includes(x));
  } catch {
    return false;
  }
})();

const TIPOS = ['wt_alv14', 'wt_alv9', 'wt_ext19', 'wt_dry', 'wt_conc15'] as const;
const PAREDES = ['reta', 'curva +1', 'inclinada +10'] as const;
const FORMAS = ['meia-lua', 'arco abatido', 'ogival', 'círculo', 'empena', 'ferradura', 'polígono côncavo (L)'] as const;
const FORMAS_TOPO = ['meia-lua', 'arco abatido', 'círculo'] as const;

const formaDe = (nome: string): FormaVarredura => {
  const f = FORMAS_VARREDURA.find((x) => x.nome === nome);
  if (!f) throw new Error(`forma "${nome}" não existe em FORMAS_VARREDURA`);
  return f;
};
const paredeDe = (nome: string) => {
  const p = PAREDES_VARREDURA.find((x) => x.nome === nome);
  if (!p) throw new Error(`parede "${nome}" não existe em PAREDES_VARREDURA`);
  return p;
};

/** Mesmo perfil da seção 5 de `furo-contorno-ext.wasm.test.ts`. */
const EMPENA: ProfilePoint[] = [{ t: 0, h: 2.4 }, { t: 3, h: 3.6 }, { t: 6, h: 2.4 }];

const codigos = (p: Project): string[] => [...new Set(openingShapeIssues(p, 'pt').map((i) => i.code))].sort();

const espessuraDe = (p: Project, l: ResolvedLayer): number => p.wallTypes.wt_alv14!.layers[l.layerIndex]!.thickness;

/** Integral independente de `chord(u)` recortada pelo topo `topo(u)`, como na seção 5 do teste `ext`. */
function areaAbaixoDoTopo(p: Project): number {
  const rw = resolveLevel(p, 'lv_0').walls.w1!;
  const g = rw.furosContorno![0]!.g;
  const c = outline(g.forma!).map(([x, z]) => [g.offset + x, g.sill + z] as const);
  const n = 40_000;
  const u0 = Math.min(...c.map((q) => q[0]));
  const u1 = Math.max(...c.map((q) => q[0]));
  const h = (u1 - u0) / n;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const u = u0 + (i + 0.5) * h;
    const zs: number[] = [];
    for (let a = 0; a < c.length; a++) {
      const [p0, p1] = [c[a]!, c[(a + 1) % c.length]!];
      if ((p0[0] <= u) !== (p1[0] <= u)) zs.push(p0[1] + ((u - p0[0]) * (p1[1] - p0[1])) / (p1[0] - p0[0]));
    }
    zs.sort((x, y) => x - y);
    const top = profileHeightAt(EMPENA, u);
    for (let k = 0; k + 1 < zs.length; k += 2) area += Math.max(0, Math.min(zs[k + 1]!, top) - zs[k]!) * h;
  }
  return area;
}

/**
 * Célula da parede com perfil de topo: a regra é a da seção 5 do teste `ext` (removido = integral do contorno abaixo do
 * topo × espessura da camada), NÃO `área × espessura` do contorno inteiro. Registra em `parede: 'topo inclinado'`.
 */
function avaliarTopo(forma: FormaVarredura): CelulaVarredura {
  const base = (): CelulaVarredura => ({
    forma: forma.nome, parede: 'topo inclinado', tipoParede: 'wt_alv14', veredito: 'ERRO', cortou: false, avisos: [], camadas: [],
  });
  let p: Project;
  try {
    p = projetoVarredura(forma, paredeDe('reta'), 'wt_alv14', { height: 3.6, topProfile: EMPENA });
  } catch (e) {
    return { ...base(), veredito: 'PAREDE_INVALIDA', detalhe: e instanceof Error ? e.message : String(e) };
  }
  try {
    const rw = resolveLevel(p, 'lv_0').walls.w1!;
    const cortou = (rw.furosContorno?.length ?? 0) > 0;
    const avisos = codigos(p);
    const celula = base();
    celula.cortou = cortou;
    celula.avisos = avisos;
    if (!cortou) {
      const veredito: Veredito = avisos.includes('forma-vao-ignorada-na-parede') ? 'IGNORADA_COM_AVISO' : 'IGNORADA_SEM_AVISO';
      return { ...celula, veredito };
    }
    const area = areaAbaixoDoTopo(p);
    const camadas: CelulaVarredura['camadas'] = [];
    for (const l of rw.layers) {
      const espessura = espessuraDe(p, l);
      const esperado = area * espessura;
      const cf = camadaFurada(rw, l, l.bands);
      if (!cf || cf.malhas === null) {
        camadas.push({ removido: cf?.removido ?? 0, esperado, espessura });
        return { ...celula, veredito: 'VOLUME_DIVERGE', camadas, detalhe: `camada ${l.layerIndex}: sem contorno` };
      }
      camadas.push({ removido: cf.removido, esperado, espessura });
      if (Math.abs(cf.removido - esperado) > 5e-6) {
        return { ...celula, veredito: 'VOLUME_DIVERGE', camadas, detalhe: `camada ${l.layerIndex}` };
      }
    }
    return { ...celula, veredito: 'OK', camadas };
  } catch (e) {
    return { ...base(), detalhe: e instanceof Error ? e.message : String(e) };
  }
}

const chave = (c: CelulaVarredura): string => `${c.forma} + ${c.parede} + ${c.tipoParede ?? '?'}`;

describe.skipIf(!temExportacoes)(`varredura das formas x tipos de parede (pulado sem as exportações; wasm: ${caminho})`, () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    const r = await instalarClienteFuroReal(bytes as Uint8Array);
    expect(r).toMatchObject({ instalado: true, prisma: true, retorno: true });
    await carregarFuroQuant(bytes as Uint8Array);
  });
  afterAll(() => definirClienteFuroContorno(null));

  it('avalia a matriz tipo x parede x forma e compara com o golden (com tipo e espessura por camada)', () => {
    const celulas: CelulaVarredura[] = [];
    for (const tipo of TIPOS) {
      for (const paredeNome of PAREDES) {
        for (const formaNome of FORMAS) celulas.push(avaliarCelula(formaDe(formaNome), paredeDe(paredeNome), tipo, true));
      }
    }
    expect(celulas).toHaveLength(TIPOS.length * PAREDES.length * FORMAS.length);
    for (const c of celulas) {
      expect(c.tipoParede).toBeDefined();
      for (const x of c.camadas) expect(x.espessura, `${c.forma} + ${c.parede} + ${c.tipoParede}`).toBeGreaterThan(0);
    }

    const topo = FORMAS_TOPO.map((nome) => avaliarTopo(formaDe(nome)));
    compararComGolden('varredura-tipos.json', [...celulas, ...topo]);

    // Contrato 1: parede reta e curva furam por contorno nos cinco tipos.
    for (const tipo of TIPOS) {
      for (const parede of ['reta', 'curva +1']) {
        for (const forma of ['meia-lua', 'arco abatido']) {
          const c = celulas.find((x) => x.forma === forma && x.parede === parede && x.tipoParede === tipo)!;
          expect(c.veredito, `${forma} + ${parede} + ${tipo}`).toBe('OK');
        }
      }
    }
    // Contrato 2: inclinada RETA fura a forma por contorno nos cinco tipos, sem o aviso (a curva inclinada não entra aqui).
    for (const c of celulas.filter((x) => x.parede === 'inclinada +10')) {
      expect(c.cortou, chave(c)).toBe(true);
      expect(c.veredito, chave(c)).toBe('OK');
      expect(c.avisos, chave(c)).not.toContain('forma-vao-ignorada-na-parede');
    }
    // Contrato 3: nenhuma célula cai em exceção.
    expect(celulas.filter((c) => c.veredito === 'ERRO').map(chave)).toEqual([]);
  });

  describe('parede com perfil de topo (empena)', () => {
    it('o vão com forma fura por contorno e o removido é a integral abaixo do topo (não área x espessura)', () => {
      const celulas = FORMAS_TOPO.map((nome) => avaliarTopo(formaDe(nome)));
      expect(celulas.map((c) => c.forma)).toEqual([...FORMAS_TOPO]);
      for (const c of celulas) {
        expect(c.parede).toBe('topo inclinado');
        expect(c.veredito, `${c.forma} + topo inclinado`).toBe('OK');
        expect(c.cortou, `${c.forma} + topo inclinado`).toBe(true);
        expect(c.camadas.length).toBeGreaterThan(0);
      }
    });
  });
});
