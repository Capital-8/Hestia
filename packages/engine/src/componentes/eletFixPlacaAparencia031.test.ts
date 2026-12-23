import { describe, expect, it } from 'vitest';
import { familiaDaBiblioteca, type Familia, type Valor } from '@hestia/model';
import type { CorpoResolvido } from './corposTipos.ts';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverFamilia } from './resolver.ts';

/*
 * Ficha elet-fix-placa-aparencia no motor: forma real das placas modulares, janelas, teclas, tomada, grade 4×4 com
 * tampas cegas, caixa reaproveitada sem interseção e furos de fixação a 60 mm nas placas (coincidindo com as orelhas da caixa). Valores literais em mm; o teto de triângulos por peça é o de antes da ficha + 30% (medidos
 * antes em 448/656/488/612/736/696/484/856/640/456/424/716/544/420 para as famílias e 448/696/904/1276/1484/1692 para
 * m1..m6, 612/736 para interruptor duplo/triplo).
 */

interface CaixaMm {
  min: [number, number, number];
  max: [number, number, number];
}

const familia = (id: string): Familia => {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
};

function resolver(id: string, tipoId?: string, valores?: Record<string, Valor>) {
  const r = resolverFamilia(familia(id), {
    ...(tipoId === undefined ? {} : { tipoId }),
    ...(valores === undefined ? {} : { valores }),
  });
  expect(r.erros, `${id}/${tipoId ?? ''}`).toEqual([]);
  return r;
}

function caixasDosCorpos(corpos: readonly CorpoResolvido[]): Array<{ corpo: CorpoResolvido; caixa: CaixaMm }> {
  const malha = malhaDosCorpos([...corpos], { semCortes: true });
  expect(malha.erros).toEqual([]);
  const caixas = new Map<number, CaixaMm>();
  for (let t = 0; t < malha.solidas.pecaDoTriangulo.length; t++) {
    const idx = malha.solidas.pecaDoTriangulo[t]!;
    let c = caixas.get(idx);
    if (!c) {
      c = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
      caixas.set(idx, c);
    }
    for (let k = 0; k < 3; k++) {
      const vi = malha.solidas.indices[t * 3 + k]!;
      for (let d = 0; d < 3; d++) {
        const v = malha.solidas.positions[vi * 3 + d]! * 1000;
        if (v < c.min[d]!) c.min[d] = v;
        if (v > c.max[d]!) c.max[d] = v;
      }
    }
  }
  return corpos.map((corpo, i) => {
    const caixa = caixas.get(i);
    if (!caixa) throw new Error(`corpo sem malha: ${corpo.id}`);
    return { corpo, caixa };
  });
}

function unir(caixas: readonly CaixaMm[]): CaixaMm {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const c of caixas) {
    for (let d = 0; d < 3; d++) {
      min[d] = Math.min(min[d]!, c.min[d]!);
      max[d] = Math.max(max[d]!, c.max[d]!);
    }
  }
  return { min, max };
}

function perto(a: number, b: number, tol = 0.05): void {
  expect(Math.abs(a - b), `${a} vs ${b}`).toBeLessThanOrEqual(tol);
}

function caixaDoPerfil(corpo: CorpoResolvido): CaixaMm | null {
  if (corpo.forma.tipo !== 'extrusao' || corpo.forma.perfil.furos.length === 0) return null;
  const furo = corpo.forma.perfil.furos[0]!;
  const xs = furo.filter((_, i) => i % 2 === 0);
  const ys = furo.filter((_, i) => i % 2 === 1);
  return {
    min: [Math.min(...xs) * 1000, 0, Math.min(...ys) * 1000],
    max: [Math.max(...xs) * 1000, 0, Math.max(...ys) * 1000],
  };
}

/** Placas 4×2 da referência (fase 1/2): placa maciça, moldura por módulo, parafusos a 80 mm e frente em −6,55 mm. */
const PLACAS_REFERENCIA = new Set(['fam_tomada_2p_t', 'fam_interruptor_simples', 'fam_interruptor_duplo', 'fam_interruptor_triplo']);

describe('placas modulares no motor: forma, janela e caixa reaproveitada', () => {
  for (const [id, tipoId, hInst] of [
    ['fam_tomada_2p_t', 'dn20', 300],
    ['fam_interruptor_simples', 'triplo', 1100],
    ['fam_interruptor_duplo', undefined, 1100],
    ['fam_interruptor_triplo', undefined, 1100],
    ['fam_interruptor_paralelo', 'paralelo', 1100],
  ] as const) {
    it(`${id}: placa 4×2 retrato 76 × 114 mm, espelho em −6..0, caixa 4×2 50 × 100 e fundo em P = 50`, () => {
      const r = resolver(id, tipoId);
      const corpos = caixasDosCorpos(r.corpos ?? []);
      const total = unir(corpos.map((c) => c.caixa));
      perto(total.max[0] - total.min[0], 76);
      perto(total.max[2] - total.min[2], 114);
      perto(total.min[0], 0);
      perto(total.min[2], hInst);
      perto(total.max[1], 50);
      if (PLACAS_REFERENCIA.has(id)) {
        // A placa de referência leva os parafusos e as fendas até −6,55 mm, 0,55 mm à frente da face do espelho.
        perto(total.min[1], -6.55);
      } else {
        expect(total.min[1]).toBeGreaterThanOrEqual(-6.05);
      }
      const espelho = corpos.find((c) => c.corpo.id === 'espelho')!;
      perto(espelho.caixa.min[1], -6);
      perto(espelho.caixa.max[1], 0);
      perto(espelho.caixa.min[0], 0);
      perto(espelho.caixa.max[0], 76);
      perto(espelho.caixa.max[2] - espelho.caixa.min[2], 114);
      expect(espelho.corpo.forma.tipo).toBe('extrusao');
      if (espelho.corpo.forma.tipo === 'extrusao') {
        expect(espelho.corpo.forma.chanfrarArestas).toBeCloseTo(0.001, 9);
        if (PLACAS_REFERENCIA.has(id)) {
          // Placa maciça da referência: sem janela vazada no espelho; cada módulo tem a sua moldura metálica.
          const espelhoDef = familia(id).corpos?.find((c) => c.id === 'espelho');
          expect(espelhoDef?.forma.tipo).toBe('extrusao');
          if (espelhoDef?.forma.tipo === 'extrusao') {
            expect(espelhoDef.forma.perfil.tipo).toBe('retangulo');
            if (espelhoDef.forma.perfil.tipo === 'retangulo') expect(espelhoDef.forma.perfil.raioCanto).toBe('5');
          }
          expect(espelho.corpo.forma.perfil.furos).toEqual([]);
          expect(caixaDoPerfil(espelho.corpo)).toBeNull();
          const molduras = corpos.filter((c) => /^(molduraJanela|interruptor_moldura\d*)$/.test(c.corpo.id));
          expect(molduras.length).toBeGreaterThanOrEqual(1);
        } else {
          const furo = caixaDoPerfil(espelho.corpo)!;
          const larguraJanela = id === 'fam_tomada_2p_t' ? 43.7 : 43.32;
          perto(furo.max[0] - furo.min[0], larguraJanela);
        }
      }
      const caixa = corpos.filter((c) => c.corpo.id.startsWith('caixaFundo'));
      const bCaixa = unir(caixa.map((c) => c.caixa));
      perto(bCaixa.max[0] - bCaixa.min[0], 50);
      perto(bCaixa.max[2] - bCaixa.min[2], 100);
      perto(bCaixa.min[1], 0);
      perto(bCaixa.max[1], 50);
      perto(bCaixa.min[0] + bCaixa.max[0], 76);
      perto(bCaixa.min[2] + bCaixa.max[2], 2 * hInst + 114);
    });
  }

  it('fam_placa_modular/m3: placa 4×4 114 × 114 mm, janela 70% × 70% (79,8 mm) centrada e caixa 4×4 100 × 100', () => {
    const r = resolver('fam_placa_modular', 'm3', { modulos: 'tecla,tecla2,tecla3', nModulos: 3 });
    const corpos = caixasDosCorpos(r.corpos ?? []);
    const espelho = corpos.find((c) => c.corpo.id === 'espelho')!;
    perto(espelho.caixa.max[0] - espelho.caixa.min[0], 114);
    perto(espelho.caixa.max[2] - espelho.caixa.min[2], 114);
    const furo = caixaDoPerfil(espelho.corpo)!;
    perto(furo.max[0] - furo.min[0], 79.8);
    perto(furo.max[2] - furo.min[2], 79.8);
    perto((furo.min[0] + furo.max[0]) / 2, 0);
    perto((furo.min[2] + furo.max[2]) / 2, 0);
    perto(((espelho.caixa.max[0] - espelho.caixa.min[0]) - (furo.max[0] - furo.min[0])) / 2, 17.1);
    const caixa = corpos.filter((c) => c.corpo.id.startsWith('caixaFundo'));
    const bCaixa = unir(caixa.map((c) => c.caixa));
    perto(bCaixa.max[0] - bCaixa.min[0], 100);
    perto(bCaixa.max[2] - bCaixa.min[2], 100);
    perto(bCaixa.min[1], 0);
    perto(bCaixa.max[1], 50);
    perto((bCaixa.min[0] + bCaixa.max[0]) / 2, 57);
    perto((bCaixa.min[2] + bCaixa.max[2]) / 2, 300 + 57);
  });

  for (const [id, hInst] of [
    ['fam_tomada_dupla', 300],
    ['fam_interruptor_tomada', 1100],
  ] as const) {
    it(`${id}: placa 4×2 76 × 114 mm, janela 57% × 57% (43,32 mm) centrada e caixa 4×2 50 × 100`, () => {
      const r = resolver(id, 'dn20');
      const corpos = caixasDosCorpos(r.corpos ?? []);
      const espelho = corpos.find((c) => c.corpo.id === 'espelho')!;
      perto(espelho.caixa.max[0] - espelho.caixa.min[0], 76);
      perto(espelho.caixa.max[2] - espelho.caixa.min[2], 114);
      const furo = caixaDoPerfil(espelho.corpo)!;
      perto(furo.max[0] - furo.min[0], 43.32);
      // O vão do espelho é fechado pelas barras superior/inferior até a janela visível de 64,98 mm (57% da altura).
      perto(furo.max[2] - furo.min[2], 114 - 2 * 16.34);
      perto((furo.min[0] + furo.max[0]) / 2, 0);
      perto((furo.min[2] + furo.max[2]) / 2, 0);
      perto(((espelho.caixa.max[0] - espelho.caixa.min[0]) - (furo.max[0] - furo.min[0])) / 2, 16.34);
      const caixa = corpos.filter((c) => c.corpo.id.startsWith('caixaFundo'));
      const bCaixa = unir(caixa.map((c) => c.caixa));
      perto(bCaixa.max[0] - bCaixa.min[0], 50);
      perto(bCaixa.max[2] - bCaixa.min[2], 100);
      perto(bCaixa.min[1], 0);
      perto(bCaixa.max[1], 50);
      perto((bCaixa.min[0] + bCaixa.max[0]) / 2, 38);
      perto((bCaixa.min[2] + bCaixa.max[2]) / 2, hInst + 57);
    });
  }
});

describe('interruptor de 2 e 3 teclas: teclas separadas de 38 × 17,67 mm com passo medido', () => {
  for (const [id, tipoId, quantidade] of [
    ['fam_interruptor_triplo', undefined, 3],
    ['fam_interruptor_simples', 'triplo', 3],
    ['fam_interruptor_duplo', undefined, 2],
    ['fam_interruptor_simples', 'duplo', 2],
  ] as const) {
    it(`${id}/${tipoId ?? 'padrao'}: ${quantidade} teclas iguais de 38 × 17,67 mm, passo de ${quantidade === 3 ? 23.4 : 46.8} mm`, () => {
      const r = resolver(id, tipoId, { tensao: 127 });
      const corpos = caixasDosCorpos(r.corpos ?? []);
      const teclas = corpos.filter((c) => /^interruptor_tecla\d*_clara$/.test(c.corpo.id));
      expect(teclas).toHaveLength(quantidade);
      for (const t of teclas) {
        perto(t.caixa.max[0] - t.caixa.min[0], 38);
        perto(t.caixa.max[2] - t.caixa.min[2], 17.67);
        perto(t.caixa.min[1], -6.35);
        perto(t.caixa.max[1], -6);
      }
      const ordenadas = [...teclas].sort((a, b) => a.caixa.min[2]! - b.caixa.min[2]!);
      const centroZ = (c: (typeof ordenadas)[number]): number => (c.caixa.min[2]! + c.caixa.max[2]!) / 2;
      const passo = quantidade === 3 ? 23.4 : 46.8;
      for (let i = 1; i < ordenadas.length; i++) {
        perto(centroZ(ordenadas[i]!) - centroZ(ordenadas[i - 1]!), passo, 0.01);
      }
      const uniao = unir(teclas.map((t) => t.caixa));
      perto(uniao.max[0] - uniao.min[0], 38);
      perto(uniao.max[2] - uniao.min[2], 46.8 + 17.67);
      perto((uniao.min[0] + uniao.max[0]) / 2, 38);
      perto((uniao.min[2] + uniao.max[2]) / 2, 1157);
    });
  }
});

describe('tomada 2P+T: janela de 38 × 17,67 mm, moldura fina e três furos em triângulo', () => {
  it('face oval preenche a janela, fica 0,2 mm à frente do espelho e os furos formam triângulo com terra acima', () => {
    const r = resolver('fam_tomada_2p_t', 'dn20');
    const corpos = caixasDosCorpos(r.corpos ?? []);
    const espelho = corpos.find((c) => c.corpo.id === 'espelho')!;
    const face = corpos.find((c) => c.corpo.id === 't1_face_clara')!;
    perto(face.caixa.max[0] - face.caixa.min[0], 36.1);
    perto(face.caixa.max[2] - face.caixa.min[2], 15.903);
    perto((face.caixa.min[0] + face.caixa.max[0]) / 2, 38);
    perto((face.caixa.min[2] + face.caixa.max[2]) / 2, 358.14);
    perto(face.caixa.min[1] - espelho.caixa.min[1], -0.2);
    perto(face.caixa.max[1], 47);
    const pinoEsq = corpos.find((c) => c.corpo.id === 't1_pino_esq')!;
    const pinoDir = corpos.find((c) => c.corpo.id === 't1_pino_dir')!;
    const terra = corpos.find((c) => c.corpo.id === 't1_terra')!;
    const centro = (c: { caixa: CaixaMm }): [number, number] => [(c.caixa.min[0] + c.caixa.max[0]) / 2, (c.caixa.min[2] + c.caixa.max[2]) / 2];
    const [xe, ze] = centro(pinoEsq);
    const [xd, zd] = centro(pinoDir);
    const [xt, zt] = centro(terra);
    expect(xe).toBeLessThan(38);
    expect(xd).toBeGreaterThan(38);
    perto(xt, 38, 0.01);
    perto(xd - xe, 19, 0.01);
    perto(ze, zd, 0.01);
    expect(zt).toBeGreaterThan(ze);
    perto(zt - ze, 2.7, 0.01);
  });
});

describe('placas 4×4: janela única 3 × 2 preenchida por módulos e tampas cegas lisas', () => {
  for (const [tipoId, n, modulos, tampas] of [
    ['m2', 2, 'tecla,tecla2', 4],
    ['m4', 4, 'tomada10,tecla,cego,tomada10', 2],
    ['m6', 6, 'tomada10,tecla,tomada10,tecla2,tomada10,tomada20', 0],
  ] as const) {
    it(`fam_placa_modular/${tipoId}: 6 células 26,6 × 39,9 preenchem a janela 79,8 × 79,8 e ${tampas} posições vagas têm tampa cega`, () => {
      const r = resolver('fam_placa_modular', tipoId, { modulos, nModulos: n, tensao: 127 });
      const corpos = caixasDosCorpos(r.corpos ?? []);
      const faces = corpos.filter((c) => /^cfg_[a-z0-9]+_face_clara$/.test(c.corpo.id) || /^tampaPosicao\d+_face_clara$/.test(c.corpo.id));
      expect(faces).toHaveLength(6);
      const centrosX = new Set<number>();
      const centrosZ = new Set<number>();
      for (const f of faces) {
        perto(f.caixa.max[0] - f.caixa.min[0], 26.6);
        perto(f.caixa.max[2] - f.caixa.min[2], 39.9);
        // Nos módulos de tecla a face fica atrás das teclas (frente −4,2); nos demais, em −5,4.
        expect([-5.4, -4.2]).toContain(Math.round(f.caixa.min[1]! * 10) / 10);
        perto(f.caixa.max[1], 47);
        centrosX.add(Math.round(((f.caixa.min[0] + f.caixa.max[0]) / 2) * 10) / 10);
        centrosZ.add(Math.round(((f.caixa.min[2] + f.caixa.max[2]) / 2) * 10) / 10);
      }
      expect([...centrosX].sort((a, b) => a - b)).toEqual([30.4, 57, 83.6]);
      expect([...centrosZ].sort((a, b) => a - b)).toEqual([337.1, 377]);
      const uniao = unir(faces.map((f) => f.caixa));
      perto(uniao.min[0], 17.1);
      perto(uniao.max[0], 96.9);
      perto(uniao.min[2], 317.1);
      perto(uniao.max[2], 396.9);
      const posicoesVagas = corpos.filter((c) => /^tampaPosicao\d+_face_clara$/.test(c.corpo.id));
      expect(posicoesVagas).toHaveLength(tampas);
      if (modulos.includes('cego')) {
        const detalhesCego = corpos.filter((c) => c.corpo.id.startsWith('cfg_cego_') && !c.corpo.id.endsWith('_face_clara'));
        expect(detalhesCego).toEqual([]);
      }
    });
  }

  it('tomada dupla e interruptor + tomada usam a mesma placa 4×2 com dois módulos empilhados sem sobrepor', () => {
    for (const [id, reais, faceIds] of [
      ['fam_tomada_dupla', ['t1_face_clara', 't2_face_clara'], ['t1_face_clara', 't2_face_clara']],
      ['fam_interruptor_tomada', ['t1_face_clara', 's1_face_clara'], ['s1_face_clara', 't1_face_clara']],
    ] as const) {
      const r = resolver(id, 'dn20', { tensao: 127 });
      const corpos = caixasDosCorpos(r.corpos ?? []);
      for (const real of reais) expect(corpos.some((c) => c.corpo.id === real), `${id}.${real}`).toBe(true);
      const tampas = corpos.filter((c) => /^tampaPosicao\d+_face_clara$/.test(c.corpo.id));
      expect(tampas).toHaveLength(0);
      const faces = corpos.filter((c) => c.corpo.id.endsWith('_face_clara') && (c.corpo.id.startsWith('t1_') || c.corpo.id.startsWith('t2_') || c.corpo.id.startsWith('s1_')));
      expect(faces).toHaveLength(2);
      const a = corpos.find((c) => c.corpo.id === faceIds[0])!.caixa;
      const b = corpos.find((c) => c.corpo.id === faceIds[1])!.caixa;
      expect(a.min[2]! >= b.max[2]! - 0.01 || b.min[2]! >= a.max[2]! - 0.01).toBe(true);
    }
  });
});

describe('caixa reaproveitada, módulos dentro da abertura e furos de fixação alinhados', () => {
  for (const [id, tipoId] of [
    ['fam_tomada_2p_t', 'dn20'],
    ['fam_interruptor_triplo', undefined],
    ['fam_tomada_dupla', 'dn20'],
    ['fam_placa_modular', 'm4'],
  ] as const) {
    it(`${id}/${tipoId ?? 'padrao'}: placa em y = 0, módulos dentro da caixa e furos alinhados ao centro`, () => {
      const valores: Record<string, Valor> | undefined = id === 'fam_placa_modular' ? { modulos: 'tomada10,tecla,cego,tomada10', nModulos: 4 } : id === 'fam_tomada_dupla' ? { tensao: 127 } : undefined;
      const r = resolver(id, tipoId, valores);
      const corpos = caixasDosCorpos(r.corpos ?? []);
      const espelho = corpos.find((c) => c.corpo.id === 'espelho')!;
      const caixa = unir(corpos.filter((c) => c.corpo.id.startsWith('caixaFundo')).map((c) => c.caixa));
      perto(espelho.caixa.max[1], 0);
      perto(caixa.min[1], 0);
      perto(caixa.max[1], 50);
      const folga = id === 'fam_placa_modular' ? 7 : 7;
      perto(espelho.caixa.min[0], caixa.min[0] - (id === 'fam_placa_modular' ? folga : 13));
      perto(espelho.caixa.min[2], caixa.min[2] - folga);
      if (id === 'fam_interruptor_triplo') {
        // Referência: placa maciça, as três teclas e as molduras ficam na frente do espelho, sem entrar na caixa.
        const chaves = corpos.filter((c) => /^interruptor_(tecla\d+_clara|moldura\d+)$/.test(c.corpo.id));
        expect(chaves).toHaveLength(6);
        for (const k of chaves) {
          expect(k.caixa.min[0], `${id}.${k.corpo.id} x min`).toBeGreaterThanOrEqual(espelho.caixa.min[0] - 0.01);
          expect(k.caixa.max[0], `${id}.${k.corpo.id} x max`).toBeLessThanOrEqual(espelho.caixa.max[0] + 0.01);
          expect(k.caixa.min[2], `${id}.${k.corpo.id} z min`).toBeGreaterThanOrEqual(espelho.caixa.min[2] - 0.01);
          expect(k.caixa.max[2], `${id}.${k.corpo.id} z max`).toBeLessThanOrEqual(espelho.caixa.max[2] + 0.01);
          expect(k.caixa.max[1]).toBeLessThanOrEqual(0.01);
          expect(k.caixa.min[1]).toBeGreaterThanOrEqual(-6.35 - 0.01);
        }
      } else {
        const modulos = corpos.filter((c) => {
          const n = c.corpo.id;
          if (n === 'espelho' || n.startsWith('espelhoPreenchimento') || n.startsWith('caixaFundo') || n.startsWith('furo_fixacao')) return false;
          return c.caixa.max[1] > 0;
        });
        expect(modulos.length).toBeGreaterThan(0);
        for (const m of modulos) {
          expect(m.caixa.min[0], `${id}.${m.corpo.id} x min`).toBeGreaterThanOrEqual(caixa.min[0] + 3 - 0.01);
          expect(m.caixa.max[0], `${id}.${m.corpo.id} x max`).toBeLessThanOrEqual(caixa.max[0] - 3 + 0.01);
          expect(m.caixa.min[2], `${id}.${m.corpo.id} z min`).toBeGreaterThanOrEqual(caixa.min[2] + 3 - 0.01);
          expect(m.caixa.max[2], `${id}.${m.corpo.id} z max`).toBeLessThanOrEqual(caixa.max[2] - 3 + 0.01);
          perto(m.caixa.max[1], 47, 0.01);
          expect(m.caixa.min[1]).toBeGreaterThanOrEqual(id === 'fam_tomada_2p_t' ? -6.5 : -5.5);
        }
      }
      const furos = ['furo_fixacao_1', 'furo_fixacao_2'].map((fid) => r.corpos!.find((c) => c.id === fid)!);
      const p1 = [furos[0]!.origem[0] * 1000, furos[0]!.origem[2] * 1000] as const;
      const p2 = [furos[1]!.origem[0] * 1000, furos[1]!.origem[2] * 1000] as const;
      const e4x4 = id === 'fam_placa_modular';
      const separacao = 60;
      perto(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]), separacao);
      perto(Math.abs(p1[0] - p2[0]), e4x4 ? 60 : 0);
      perto(Math.abs(p1[1] - p2[1]), e4x4 ? 0 : 60);
      const centroX = (espelho.caixa.min[0] + espelho.caixa.max[0]) / 2;
      const centroZ = (espelho.caixa.min[2] + espelho.caixa.max[2]) / 2;
      perto((p1[0] + p2[0]) / 2, centroX);
      perto((p1[1] + p2[1]) / 2, centroZ);
    });
  }
});

describe('desempenho das placas: triângulos por peça dentro de +30% do valor anterior', () => {
  const LIMITES: ReadonlyArray<readonly [string, string | undefined, number]> = [
    ['fam_tomada_2p_t', 'dn20', 582],
    ['fam_tomada_dupla', 'dn20', 852],
    ['fam_tomada_especifica', 'tue_127', 582],
    ['fam_interruptor_simples', 'simples', 634],
    ['fam_interruptor_simples', 'duplo', 795],
    ['fam_interruptor_simples', 'triplo', 956],
    ['fam_interruptor_paralelo', 'paralelo', 634],
    ['fam_interruptor_tomada', 'dn20', 904],
    ['fam_tomada_tv', 'baixa', 629],
    ['fam_tomada_dados', 'baixa', 1112],
    ['fam_tomada_telefone', 'baixa', 832],
    ['fam_tomada_cabo', 'baixa', 592],
    ['fam_tomada_cego', 'baixa', 551],
    ['fam_tomada_campainha', 'alta', 930],
    ['fam_interruptor_dimmer', 'media', 629],
    ['fam_interruptor_bipolar', 'media', 707],
    ['fam_interruptor_pulsador', 'media', 546],
    ['fam_sensor_presenca_placa', 'alta', 546],
    ['fam_placa_modular', 'm1', 582],
    ['fam_placa_modular', 'm2', 904],
    ['fam_placa_modular', 'm3', 1175],
    ['fam_placa_modular', 'm4', 1658],
    ['fam_placa_modular', 'm5', 1929],
    ['fam_placa_modular', 'm6', 2199],
    ['fam_interruptor_duplo', undefined, 795],
    ['fam_interruptor_triplo', undefined, 956],
  ];
  for (const [id, tipoId, limite] of LIMITES) {
    it(`${id}/${tipoId ?? 'padrao'}: no máximo ${limite} triângulos`, () => {
      const r = resolver(id, tipoId);
      const malha = malhaDosCorpos(r.corpos ?? [], { semCortes: true });
      const tris = malha.solidas.indices.length / 3;
      expect(tris).toBeGreaterThan(0);
      expect(tris).toBeLessThanOrEqual(limite);
    });
  }
});
