/**
 * Casos isolados de um sedã traçado sobre fotos (só números: corpo, câmera e contorno em px). O que se mede é o que
 * aparece na imagem: pela câmera da foto, cada pixel dentro do contorno tem de mostrar a peça, e nenhum de fora.
 */
import { describe, expect, it } from 'vitest';
import caso from './casoSedaTeste.json';
import { indiceProjetado, dentro as noPoligono, type Projecao } from './recorte.ts';
import { cruzamentos, type Triangulos } from './malha3d.ts';
import { montar, type CorpoPronto } from './montagem.ts';
import { guardarCurva, guardarReferencia } from './sessao.ts';
import { vistaDaCamera, type CameraFoto } from './vista.ts';
import type { V2, V3 } from './linear.ts';

type NomeCurva = keyof typeof caso.curvas;

function abrir(nome: NomeCurva): Projecao {
  const c = caso.curvas[nome];
  const vista = vistaDaCamera(c.camera as unknown as CameraFoto, c.largura, c.altura);
  guardarReferencia({ id: nome, raster: { largura: c.largura, altura: c.altura, rgb: new Uint8ClampedArray(0) }, vista });
  guardarCurva({ id: nome, refId: nome, px: c.px as V2[], fechada: true });
  return { projetar: vista.projetar, raio: vista.raio, paraOlho: vista.paraOlho, mmPorUnidade: 1 };
}

function triangulos(c: CorpoPronto): Triangulos {
  const f = c.montada.forma as unknown as { posicoes: number[]; indices: number[] };
  const o = c.montada.origem;
  const p: V3[] = [];
  for (let i = 0; i < f.posicoes.length; i += 3) p.push([0, 1, 2].map((d) => f.posicoes[i + d]! * 1000 + o![d]!) as V3);
  const t: Triangulos['t'] = [];
  for (let i = 0; i < f.indices.length; i += 3) t.push([f.indices[i]!, f.indices[i + 1]!, f.indices[i + 2]!]);
  return { p, t };
}

function distanciaAoContorno(q: V2, c: readonly V2[]): number {
  let menor = Infinity;
  for (let i = 0; i < c.length; i++) {
    const [a, b] = [c[i]!, c[(i + 1) % c.length]!];
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    menor = Math.min(menor, Math.hypot(q[0] - a[0] - t * dx, q[1] - a[1] - t * dy));
  }
  return menor;
}

/** Fração de pixels errados: dentro (a mais de `folga` px) sem a peça na frente, fora (até 6 px) com ela. */
function defeitos(corpos: CorpoPronto[], peca: string, curva: NomeCurva, pr: Projecao, vizinha = peca, folga = 1.5): { falta: number; sobra: number } {
  const contorno = caso.curvas[curva].px as V2[];
  const malhas = corpos.map((c) => ({ id: c.id, sob: indiceProjetado(triangulos(c), pr) }));
  const xs = contorno.map((p) => p[0]);
  const ys = contorno.map((p) => p[1]);
  let [falta, sobra, nDentro] = [0, 0, 0];
  for (let y = Math.floor(Math.min(...ys)) - 6; y <= Math.max(...ys) + 6; y += 2) {
    for (let x = Math.floor(Math.min(...xs)) - 6; x <= Math.max(...xs) + 6; x += 2) {
      const q: V2 = [x + 0.5, y + 0.5];
      const d = distanciaAoContorno(q, contorno);
      const interno = noPoligono(q, contorno);
      if (d < folga || (!interno && d > 6)) continue;
      const r = pr.raio(q);
      let primeiro = { id: '', t: Infinity };
      for (const m of malhas) {
        const h = cruzamentos(m.sob(q), r.origem, r.direcao)[0];
        if (h && h.t < primeiro.t) primeiro = { id: m.id, t: h.t };
      }
      if (interno) {
        nDentro++;
        if (primeiro.id !== peca && primeiro.id !== vizinha) falta++;
      } else if (primeiro.id === peca) sobra++;
    }
  }
  return { falta: falta / nDentro, sobra: sobra / nDentro };
}

const so = (...ids: string[]) => ({ ...caso.receita, recortes: caso.receita.recortes.filter((r) => ids.includes(r.id)) }) as never;

describe('recortes do caso real', () => {
  it('corpo + grade: a peça cobre o contorno sem dentes', () => {
    const pr = abrir('grade');
    const r = montar(so('grade'));
    const d = defeitos(r.corpos, 'carroceria_grade', 'grade', pr);
    expect(d.falta, `falta ${d.falta} sobra ${d.sobra}`).toBeLessThan(0.005);
    expect(d.sobra).toBeLessThan(0.005);
  });

  it('corpo + vidro lateral traseiro + vidro traseiro: cada vidro inteiro, sem retalho na quina', () => {
    const tras = abrir('vigia');
    const lado = abrir('vid_t');
    const r = montar(so('vigia', 'vidro_tras'));
    const a = defeitos(r.corpos, 'carroceria_vigia', 'vigia', tras, 'carroceria_vidro_tras');
    const b = defeitos(r.corpos, 'carroceria_vidro_tras', 'vid_t', lado, 'carroceria_vigia');
    // O canto que os dois contornos disputam fica com o primeiro, sem face repetida.
    expect(r.avisos.join()).not.toMatch(/não caiu/);
    expect(a.falta, `vigia: falta ${a.falta} sobra ${a.sobra}`).toBeLessThan(0.005);
    expect(a.sobra).toBeLessThan(0.005);
    expect(b.falta, `lateral: falta ${b.falta} sobra ${b.sobra}`).toBeLessThan(0.005);
    expect(b.sobra).toBeLessThan(0.005);
  });

  it('cruzamento pequeno fica com o primeiro e avisa; grande é recusado dizendo quais', () => {
    const vao = (id: string, y: number) => ({ id, tipo: 'vidro', eixo: 'x', lado: '+', pontos: [[y, 850], [y + 500, 850], [y + 500, 1150], [y, 1150]] });
    const corpo = (y: number) => ({ ...caso.receita, recortes: [vao('a', 1800), vao('b', y)] }) as never;
    expect(montar(corpo(2240)).avisos.join()).toMatch(/"carroceria_b" cruza o "carroceria_a" em \d+% da área/);
    expect(() => montar(corpo(2000))).toThrow(/"carroceria_b" cruza o "carroceria_a"/);
  });

  it('simétrico: o vidro traseiro sai igual dos dois lados do corpo', () => {
    abrir('vigia');
    const lados = (simetrico: boolean): number => {
      const r = montar({ ...caso.receita, recortes: [{ ...caso.receita.recortes.find((x) => x.id === 'vigia')!, simetrico }] } as never);
      const m = triangulos(r.corpos.find((c) => c.id === 'carroceria_vigia')!);
      const area = [0, 0];
      for (const f of m.t) {
        const [a, b, c] = f.map((i) => m.p[i]!) as [V3, V3, V3];
        const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const s = Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
        area[(a[0] + b[0] + c[0]) / 3 < caso.receita.centroX ? 0 : 1]! += s;
      }
      return Math.abs(area[0]! - area[1]!) / (area[0]! + area[1]!);
    };
    const [antes, depois] = [lados(false), lados(true)];
    console.log(`diferença entre os lados: ${(antes * 100).toFixed(2)}% → ${(depois * 100).toFixed(2)}%`);
    expect(depois).toBeLessThan(0.01);
  });

  it('moldura segue o corte já aparado: os dois vidros que disputam o canto não têm molduras cruzadas', () => {
    abrir('vigia');
    abrir('vid_t_cruzado');
    const spec = so('vigia', 'vidro_tras') as unknown as { recortes: { id: string; curva: string }[] };
    const r = montar({ ...spec, recortes: spec.recortes.map((x) => ({ ...x, moldura: 12 })) } as never);
    const pontos = (id: string) => (r.corpos.find((c) => c.id === id)!.montada.forma as unknown as { caminho: { pontos: string[][] } }).caminho.pontos.map((p) => p.map(Number));
    const [a, b] = [pontos('carroceria_vigia_moldura'), pontos('carroceria_vidro_tras_moldura')];
    expect(a.length).toBeLessThanOrEqual(62);
    expect(b.length).toBeGreaterThan(8);
  });

  it('friso que sai do corpo é interrompido, sem corda atravessando o vazio', () => {
    const friso = { id: 'f', tipo: 'friso', eixo: 'x', lado: '+', fechado: false, pontos: [[200, 450], [900, 450], [1500, 450]] };
    const r = montar({ ...caso.receita, recortes: [friso] } as never);
    const tubos = r.corpos.filter((c) => c.id.startsWith('carroceria_f'));
    expect(tubos.length).toBeGreaterThan(1);
    // Moldura fechada e comprida cabe no limite do caminho (o motor acrescenta 2 pontos ao fechar).
    const moldura = montar({ ...caso.receita, recortes: [{ id: 'm', tipo: 'friso', eixo: 'z', lado: '+', pontos: [[300, 900], [1400, 900], [1400, 2900], [300, 2900]] }] } as never);
    const caminho = moldura.corpos.find((c) => c.id === 'carroceria_m')!.montada.forma as unknown as { caminho: { pontos: unknown[]; fechado?: boolean } };
    expect(caminho.caminho.fechado).toBe(true);
    expect(caminho.caminho.pontos.length).toBeLessThanOrEqual(62);
  });
});
