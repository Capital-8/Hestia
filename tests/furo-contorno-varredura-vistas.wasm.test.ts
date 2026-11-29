/**
 * Varredura `forma do vão × parede` nas VISTAS com o Rust REAL (ficha EV-3). Para cada célula mede a área do vão na elevação,
 * se o corte transversal abre a parede e se o DXF do nível mostra o vão (parede interrompida ou projeção, ver `medirDxf`). NÃO corrige produto: grava a TABELA
 * de veredito em `tests/golden/varredura-vistas.json`. Roda só em `npm run test:wasm`; sem o binário com as exportações a
 * suíte é pulada.
 */
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { MultiPolygon } from '@hestia/geom';
import { ProjectStore, type Opening, type Project } from '@hestia/model';
import {
  areaPerimetroDoContorno, computeSection, definirClienteFuroContorno, frameOfWall, instalarClienteFuroReal, openingGeometry,
} from '../packages/engine/src/index.ts';
import { carregarFuroQuant } from '../packages/geom/src/index.ts';
import { caminhoDoWasm } from '../packages/geom/src/kernel/caminhoWasm.ts';
import { planDxf } from '../apps/web/src/editor/dxfExport.ts';
import {
  FORMAS_VARREDURA, PAREDES_VARREDURA, compararComGolden, projetoVarredura,
  type FormaVarredura, type ParedeVarredura,
} from './helpers/varreduraFuro.ts';

const caminho = caminhoDoWasm();
const bytes = existsSync(caminho) ? readFileSync(caminho) : null;
const temExportacoes = ((): boolean => {
  if (!bytes) return false;
  try {
    const n = WebAssembly.Module.exports(new WebAssembly.Module(new Uint8Array(bytes))).map((e) => e.name);
    return ['furo_prisma_furar', 'furo_retorno_vao', 'furo_quant_vao', 'furo_quant_parede'].every((x) => n.includes(x));
  } catch {
    return false;
  }
})();

/** Lista fixa da ficha: só estas formas e paredes entram na tabela. */
const FORMAS = ['meia-lua', 'arco abatido', 'ogival', 'círculo', 'empena', 'ferradura', 'polígono côncavo (L)'] as const;
const PAREDES = ['reta', 'curva +1', 'inclinada +10'] as const;

type VereditoVista = 'OK' | 'DIVERGE' | 'NAO_AVALIADO';

/** Uma coluna da célula: o veredito e, quando não é OK, o motivo medido. */
interface ResultadoColuna {
  veredito: VereditoVista;
  detalhe?: string;
}

interface CelulaVistas {
  forma: string;
  parede: string;
  elevacao: VereditoVista;
  corte: VereditoVista;
  dxf: VereditoVista;
  detalhe?: string;
}

const formaDe = (nome: string): FormaVarredura => {
  const f = FORMAS_VARREDURA.find((x) => x.nome === nome);
  if (!f) throw new Error(`forma "${nome}" não existe em FORMAS_VARREDURA`);
  return f;
};
const paredeDe = (nome: string): ParedeVarredura => {
  const p = PAREDES_VARREDURA.find((x) => x.nome === nome);
  if (!p) throw new Error(`parede "${nome}" não existe em PAREDES_VARREDURA`);
  return p;
};

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Ponto dentro de um MultiPolygon (regra par-ímpar, como o teste dos vãos nas vistas). */
function dentro(m: MultiPolygon, [x, y]: [number, number]): boolean {
  let inside = false;
  for (const poly of m) for (const ring of poly) for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!;
    const b = ring[j]!;
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Área líquida de um MultiPolygon (externo menos furos), independente do motor. */
function areaDoMulti(m: MultiPolygon): number {
  let total = 0;
  for (const poly of m) {
    poly.forEach((ring, i) => {
      let a2 = 0;
      for (let k = 0; k < ring.length; k++) {
        const p = ring[k]!;
        const q = ring[(k + 1) % ring.length]!;
        a2 += p.x * q.y - q.x * p.y;
      }
      total += (i === 0 ? 1 : -1) * Math.abs(a2 / 2);
    });
  }
  return total;
}

/**
 * Linha de elevação: paralela ao eixo do vão (`g.u`), 3 m à frente da face e com profundidade para atravessar a parede.
 * Na parede reta é a mesma linha de `sectionVaosNasVistas.test.ts` (y = −3); na curva, acompanha o eixo local do vão em
 * vez de ficar oblíqua a ele (plano oblíquo cai no retângulo, docs/estudo-esquadrias/29 e 33).
 */
function linhaDeElevacao(p: Project): { a: { x: number; y: number }; b: { x: number; y: number }; depth: number } {
  const g = openingGeometry(p, p.elements.o_forma as Opening, frameOfWall(p, 'w1')!);
  const o = { x: g.center.x - g.n.x * 3, y: g.center.y - g.n.y * 3 };
  return {
    a: { x: o.x - g.u.x * 4, y: o.y - g.u.y * 4 },
    b: { x: o.x + g.u.x * 4, y: o.y + g.u.y * 4 },
    depth: 7,
  };
}

/** Corte transversal pelo centro do vão (`offset: 3` da parede de (0,0) a (6,0)). */
const LINHA_CORTE = { a: { x: 3, y: -2 }, b: { x: 3, y: 2 }, depth: 4 };

/**
 * Elevação: área da região do vão × área real do contorno. Tolerância de 3% na parede reta e 8% na curva +1; na inclinada
 * +10 mede igual, mas a ficha não exige um resultado (o golden registra o que der). Sem o vão na seção, NAO_AVALIADO.
 */
function medirElevacao(p: Project, forma: FormaVarredura, parede: ParedeVarredura): ResultadoColuna {
  try {
    const r = computeSection(p, linhaDeElevacao(p));
    const o = r.openings.find((x) => x.openingId === 'o_forma');
    if (!o) return { veredito: 'NAO_AVALIADO', detalhe: 'a seção de elevação não devolveu o vão o_forma' };
    const contorno = areaPerimetroDoContorno(forma.shape).area;
    if (!(contorno > 0)) return { veredito: 'NAO_AVALIADO', detalhe: 'área do contorno do vão é zero' };
    const area = areaDoMulti(o.polygons);
    const razao = area / contorno;
    const tolerancia = parede.nome === 'curva +1' ? 0.08 : 0.03;
    if (Math.abs(1 - razao) < tolerancia) return { veredito: 'OK' };
    const semContorno = o.contorno === undefined ? '; sem contorno do vão (forma não aplicada nesta vista)' : '';
    return {
      veredito: 'DIVERGE',
      detalhe: `razão área/contorno ${razao.toFixed(6)} (tol ${(tolerancia * 100).toFixed(0)}%)${semContorno}`,
    };
  } catch (e) {
    return { veredito: 'DIVERGE', detalhe: `elevação lançou: ${mensagemDe(e)}` };
  }
}

/**
 * Corte: só a parede (`wallId: 'w1'`) conta como preenchimento. No centro da espessura, alguma cota da caixa do vão tem de
 * estar fora do corte (o vão aberto interrompe o preenchimento).
 */
function medirCorte(p: Project): ResultadoColuna {
  try {
    const r = computeSection(p, LINHA_CORTE);
    const o = r.openings.find((x) => x.openingId === 'o_forma');
    if (!o) return { veredito: 'NAO_AVALIADO', detalhe: 'a seção de corte não devolveu o vão o_forma' };
    if (!o.cut) return { veredito: 'DIVERGE', detalhe: 'o plano de corte não atravessa o vão' };
    const cutParede: MultiPolygon = r.cut.filter((c) => c.sources.some((s) => s.wallId === 'w1')).map((c) => c.polygons).flat();
    if (cutParede.length === 0) return { veredito: 'DIVERGE', detalhe: 'a parede não aparece cortada no centro do vão' };
    const t = (o.t0 + o.t1) / 2;
    const abertos = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
      .filter((f) => !dentro(cutParede, [t, o.z0 + f * (o.z1 - o.z0)])).length;
    if (abertos === 0) {
      return { veredito: 'DIVERGE', detalhe: `parede cobre o vão no corte (t=${t.toFixed(3)}, z=${o.z0.toFixed(3)}..${o.z1.toFixed(3)})` };
    }
    return { veredito: 'OK' };
  } catch (e) {
    return { veredito: 'DIVERGE', detalhe: `corte lançou: ${mensagemDe(e)}` };
  }
}

/** Par código/valor de um DXF já quebrado em linhas. */
interface ParDxf {
  code: number;
  value: string;
}

function registrosDxf(texto: string): Array<{ type: string; pairs: ParDxf[] }> {
  const linhas = texto.split('\r\n');
  const out: Array<{ type: string; pairs: ParDxf[] }> = [];
  for (let i = 0; i + 1 < linhas.length; i += 2) {
    const code = Number(linhas[i]);
    const value = linhas[i + 1] ?? '';
    if (code === 0) out.push({ type: value, pairs: [] });
    else out.at(-1)?.pairs.push({ code, value });
  }
  return out;
}

/** Polilinhas fechadas (flag 70 = 1), tanto POLYLINE 2D quanto LWPOLYLINE. */
function polilinhasFechadas(dxf: string): number {
  return registrosDxf(dxf).filter((r) =>
    (r.type === 'POLYLINE' || r.type === 'LWPOLYLINE') && r.pairs.some((p) => p.code === 70 && p.value === '1'),
  ).length;
}

/** Polilinhas (abertas ou fechadas) nas camadas da abertura (`ABERTURA_SIMBOLO`, `ABERTURA_ACIMA`, `ABERTURA_ABAIXO`, em pt). */
function polilinhasDaAbertura(dxf: string): number {
  return registrosDxf(dxf).filter((r) =>
    (r.type === 'POLYLINE' || r.type === 'LWPOLYLINE') && r.pairs.some((p) => p.code === 8 && p.value.startsWith('ABERTURA')),
  ).length;
}

/** O mesmo projeto sem o vão `o_forma`, para isolar o que o vão acrescenta ao DXF. */
function projetoSemVao(p: Project): Project {
  const s = new ProjectStore(structuredClone(p));
  s.exec({ type: 'deleteElements', ids: ['o_forma'] });
  return s.project;
}

/** Cota do plano de corte da planta acima da base da parede quando o nível não define `cutZ` (`PLAN_CUT` de `resolve.ts`). */
const CORTE_DA_PLANTA = 1.2;

/**
 * DXF do nível: não pode lançar e o vão tem de aparecer. O critério depende de onde o vão fica em relação ao plano de
 * corte da planta (1,20 m; parede e nível na cota 0):
 * - vão que ATRAVESSA o plano (peitoril < 1,20 < topo): a parede cortada é interrompida, então o DXF ganha ao menos uma
 *   polilinha fechada (a parede vira dois trechos);
 * - vão todo acima, todo abaixo ou só tangente ao plano: a convenção da planta é NÃO interromper a parede (no plano de
 *   corte não há furo) e desenhar o vão em projeção (`ABERTURA_ACIMA`/`ABERTURA_ABAIXO`, ou o símbolo). Exigir polilinha
 *   fechada nesses casos era falso positivo: o círculo de peitoril 1,20 tem largura zero na cota 1,20 e a meia-lua de
 *   peitoril 2,10 fica toda acima do corte; o controle retangular com peitoril 1,25 ou 2,10 dá o mesmo resultado (medido
 *   na revisão do EV-3). Aí basta o vão acrescentar polilinhas nas camadas da abertura.
 * Um lançamento é DIVERGE (o DXF do nível é uma API disponível fora do app).
 */
function medirDxf(p: Project, forma: FormaVarredura): ResultadoColuna {
  try {
    const com = planDxf(p, 'lv_0', true, undefined, 'pt');
    const sem = planDxf(projetoSemVao(p), 'lv_0', true, undefined, 'pt');
    const nCom = polilinhasFechadas(com);
    const nSem = polilinhasFechadas(sem);
    const atravessa = forma.sill < CORTE_DA_PLANTA && forma.sill + forma.shape.height > CORTE_DA_PLANTA;
    if (atravessa) {
      if (nCom - nSem >= 1) return { veredito: 'OK' };
      return { veredito: 'DIVERGE', detalhe: `vão atravessa o corte da planta e a parede não abre: polilinhas fechadas com o vão ${nCom}, sem o vão ${nSem}` };
    }
    const daAbertura = polilinhasDaAbertura(com) - polilinhasDaAbertura(sem);
    if (daAbertura >= 1) return { veredito: 'OK' };
    return { veredito: 'DIVERGE', detalhe: `vão fora do corte da planta sem projeção: polilinhas da abertura +${daAbertura}` };
  } catch (e) {
    return { veredito: 'DIVERGE', detalhe: `DXF lançou: ${mensagemDe(e)}` };
  }
}

function avaliarVistas(forma: FormaVarredura, parede: ParedeVarredura): CelulaVistas {
  let p: Project;
  try {
    p = projetoVarredura(forma, parede);
  } catch (e) {
    const motivo = `projeto da célula lançou: ${mensagemDe(e)}`;
    return { forma: forma.nome, parede: parede.nome, elevacao: 'NAO_AVALIADO', corte: 'NAO_AVALIADO', dxf: 'NAO_AVALIADO', detalhe: motivo };
  }
  const elevacao = medirElevacao(p, forma, parede);
  const corte = medirCorte(p);
  const dxf = medirDxf(p, forma);
  const detalhes: string[] = [];
  if (elevacao.veredito !== 'OK') detalhes.push(`elevacao: ${elevacao.detalhe ?? elevacao.veredito}`);
  if (corte.veredito !== 'OK') detalhes.push(`corte: ${corte.detalhe ?? corte.veredito}`);
  if (dxf.veredito !== 'OK') detalhes.push(`dxf: ${dxf.detalhe ?? dxf.veredito}`);
  return {
    forma: forma.nome,
    parede: parede.nome,
    elevacao: elevacao.veredito,
    corte: corte.veredito,
    dxf: dxf.veredito,
    ...(detalhes.length > 0 ? { detalhe: detalhes.join('; ') } : {}),
  };
}

describe.skipIf(!temExportacoes)(`varredura das formas x paredes nas vistas (pulado sem as exportações; wasm: ${caminho})`, () => {
  beforeAll(async () => {
    definirClienteFuroContorno(null);
    const r = await instalarClienteFuroReal(bytes as Uint8Array);
    expect(r).toMatchObject({ instalado: true, prisma: true, retorno: true });
    await carregarFuroQuant(bytes as Uint8Array);
  });
  afterAll(() => definirClienteFuroContorno(null));

  it('mede elevação, corte e DXF de cada célula e compara com o golden', () => {
    const celulas: CelulaVistas[] = [];
    for (const nomeParede of PAREDES) {
      for (const nomeForma of FORMAS) {
        celulas.push(avaliarVistas(formaDe(nomeForma), paredeDe(nomeParede)));
      }
    }
    expect(celulas).toHaveLength(FORMAS.length * PAREDES.length);
    expect(celulas.map((c) => `${c.forma} + ${c.parede}`)).toEqual(
      PAREDES.flatMap((parede) => FORMAS.map((forma) => `${forma} + ${parede}`)),
    );
    compararComGolden('varredura-vistas.json', celulas);
  });
});
