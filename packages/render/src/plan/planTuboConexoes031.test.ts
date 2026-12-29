import { pointInRing } from '@hestia/geom';
import { geometriaConexaoPlanta, ligacoesDoComponenteNoMundo, resolverComponente, trechoDeTubo, type GeometriaConexaoPlanta } from '@hestia/engine';
import { BIBLIOTECA_MEP, createEmptyProject, ProjectStore, type Component, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { componentsPlanOps } from './planComponents.ts';
import { estatisticasTuboPlanta, zerarEstatisticasTuboPlanta } from './planTubo.ts';
import { LIGHT, type StrokeOp } from './types.ts';

/*
 * Ficha hidro-simbolos (031): desenho em planta das conexões de tubo. Cada peça oferece um contorno único, com as faces das
 * bocas nos pontos das ligações; os tubos encostam nela (as linhas não entram na peça). A mesma geometria vale para a folha
 * (mesmo `componentsPlanOps`) e para a exportação (ver o teste do DXF no pacote io).
 */

const AGUA = 'fam_pvc_soldavel_tubo_corte';
const ESGOTO = 'fam_pvc_esgoto_tubo_corte';
const HP: [number, number] = [Math.PI / 2, Math.PI / 2];
const H: [number, number] = [Math.PI / 2, 0];

interface Caso {
  id: string;
  incl?: [number, number];
  tipo: 'joelho' | 'reducao' | 'te';
  angulo?: number;
  excentrica?: boolean;
}

const CASOS: Caso[] = [
  { id: 'fam_pvc_esgoto_joelho45', incl: HP, tipo: 'joelho', angulo: 45 },
  { id: 'fam_pvc_esgoto_joelho90', incl: HP, tipo: 'joelho', angulo: 90 },
  { id: 'fam_pvc_soldavel_joelho45', incl: HP, tipo: 'joelho', angulo: 45 },
  { id: 'fam_pvc_soldavel_joelho90', incl: HP, tipo: 'joelho', angulo: 90 },
  { id: 'fam_pvc_esgoto_reducao_excentrica', incl: HP, tipo: 'reducao', excentrica: true },
  { id: 'fam_pvc_soldavel_luva_reducao', incl: HP, tipo: 'reducao' },
  { id: 'fam_agua_fria_reducao', incl: H, tipo: 'reducao', excentrica: true },
  { id: 'fam_esgoto_reducao', incl: H, tipo: 'reducao', excentrica: true },
  { id: 'fam_pvc_esgoto_te', incl: HP, tipo: 'te', angulo: 90 },
  { id: 'fam_pvc_esgoto_juncao45', incl: HP, tipo: 'te', angulo: 45 },
  { id: 'fam_pvc_soldavel_te', incl: HP, tipo: 'te', angulo: 90 },
  { id: 'fam_esgoto_te', tipo: 'te', angulo: 90 },
  { id: 'fam_esgoto_juncao45', tipo: 'te', angulo: 45 },
];

function familiaDe(id: string) {
  const f = BIBLIOTECA_MEP.find((x) => x.id === id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return structuredClone(f);
}

const DN_AGUA = [20, 25, 32, 40, 50, 60, 75, 85, 110];
const DN_ESGOTO = [40, 50, 75, 100, 150, 200];
const dnMaisProximo = (mm: number, agua: boolean): number =>
  (agua ? DN_AGUA : DN_ESGOTO).reduce((melhor, x) => (Math.abs(x - mm) < Math.abs(melhor - mm) ? x : melhor));
const perp = (d: { x: number; y: number }) => ({ x: -d.y, y: d.x });
const dot = (p: { x: number; y: number }, d: { x: number; y: number }) => p.x * d.x + p.y * d.y;
const delta = (a: { x: number; y: number }, b: { x: number; y: number }) => ({ x: a.x - b.x, y: a.y - b.y });

/** Cena com a conexão em (0, 0) e um tubo em cada boca, com a ponta recuada até o fundo da bolsa (como a ferramenta faz). */
function cena(caso: Caso): { p: Project; geo: GeometriaConexaoPlanta; conn: Component } {
  const p = createEmptyProject('hidro-simbolos-031');
  p.componentFamilies = {};
  const agua = caso.id.includes('soldavel') || caso.id.includes('agua_fria');
  const legado = !caso.id.includes('pvc_');
  const tuboId = legado ? (agua ? 'fam_tubo_agua_fria' : 'fam_tubo_esgoto') : agua ? AGUA : ESGOTO;
  const f = familiaDe(caso.id);
  const tubo = familiaDe(tuboId);
  p.componentFamilies[caso.id] = f;
  p.componentFamilies[tuboId] = tubo;
  const conn: Component = {
    id: 'c', kind: 'component', familyId: caso.id, typeId: f.tipoPadrao ?? null, levelId: p.levels[0]!.id,
    order: 1, x: 0, y: 0, z: 0.5, rotation: 0, mirrored: false, mark: 'c',
    ...(caso.incl ? { inclinacao: caso.incl } : {}),
  };
  p.elements.c = conn;
  const res = resolverComponente(p, conn);
  const geo = geometriaConexaoPlanta(p, conn, res)!;
  const ligs = ligacoesDoComponenteNoMundo(res, conn);
  const elos: NonNullable<Component['ligacoes']> = {};
  ligs.forEach((l, i) => {
    const P = { x: l.posicaoMundo[0], y: l.posicaoMundo[1], z: l.posicaoMundo[2] };
    const D = { x: l.direcaoMundo[0], y: l.direcaoMundo[1], z: l.direcaoMundo[2] };
    const B = l.encaixe?.tipo === 'bolsa' ? l.encaixe.profundidade : 0;
    const a: [number, number, number] = [P.x - D.x * B, P.y - D.y * B, P.z - D.z * B];
    const b: [number, number, number] = [P.x + D.x * 1.2, P.y + D.y * 1.2, P.z + D.z * 1.2];
    const dn = dnMaisProximo(l.diametro * 1000, agua);
    const t = trechoDeTubo(a, b, { id: tuboId }, dn, { id: `t${i}`, levelId: p.levels[0]!.id })!;
    const tRes = resolverComponente(p, t);
    const tLigs = ligacoesDoComponenteNoMundo(tRes, t);
    const near = [...tLigs].sort((x, y) => Math.hypot(x.posicaoMundo[0] - a[0], x.posicaoMundo[1] - a[1], x.posicaoMundo[2] - a[2]) - Math.hypot(y.posicaoMundo[0] - a[0], y.posicaoMundo[1] - a[1], y.posicaoMundo[2] - a[2]))[0]!;
    p.elements[t.id] = { ...t, ligacoes: { [near.id]: { componenteId: 'c', ligacaoId: l.id } } };
    elos[l.id] = { componenteId: t.id, ligacaoId: near.id };
  });
  p.elements.c = { ...conn, ligacoes: elos };
  return { p, geo, conn: p.elements.c as Component };
}

const opsDe = (p: Project) => componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined);
const fechados = (o: ReturnType<typeof opsDe>): StrokeOp[] => o.strokes.filter((s) => s.closed);
const abertos = (o: ReturnType<typeof opsDe>): StrokeOp[] => o.strokes.filter((s) => !s.closed);

/** Pontos do contorno sobre a face da boca: mesma cota axial da boca (dot(P-boca, direcao) ≈ 0). */
function faceDaBoca(contorno: readonly { x: number; y: number }[], boca: GeometriaConexaoPlanta['bocas'][number]) {
  const n = perp(boca.direcao);
  const naFace = contorno.filter((q) => Math.abs(dot(delta(q, boca.ponto), boca.direcao)) < 2e-5);
  const laterais = naFace.map((q) => dot(delta(q, boca.ponto), n));
  const min = Math.min(...laterais), max = Math.max(...laterais);
  return { min, max, largura: max - min, centro: (min + max) / 2, n };
}

describe('conexões de tubo na planta (031): contorno único e bocas nas pontas dos tubos', () => {
  for (const caso of CASOS) {
    it(`${caso.id}: contorno único, boca centrada nas pontas e linhas do tubo fora da peça`, () => {
      const { p, geo } = cena(caso);
      expect(geo.contorno).not.toBeNull();
      const contorno = geo.contorno!;
      const o = opsDe(p);
      const fech = fechados(o);
      expect(fech).toHaveLength(1);
      expect(fech[0]!.pts.length).toBeGreaterThanOrEqual(4);
      expect(o.fills.some((f) => f.polygons.some((poly) => poly[0]?.length === contorno.length))).toBe(true);
      expect(fech[0]!.pts.length).toBe(contorno.length);

      const linhas = abertos(o);
      expect(linhas).toHaveLength(2 * geo.bocas.length);
      for (const s of linhas) expect(s.pts).toHaveLength(2);

      for (const boca of geo.bocas) {
        const face = faceDaBoca(contorno, boca);
        expect(face.largura).toBeGreaterThan(boca.diametro - 2e-4);
        expect(Math.abs(face.centro)).toBeLessThan(2e-5);
        // A face existe no contorno: há vértices dos dois lados da boca.
        expect(face.min).toBeLessThan(-boca.diametro * 0.4);
        expect(face.max).toBeGreaterThan(boca.diametro * 0.4);

        // Os dois traços do tubo encostam na face da boca: as pontas têm a mesma cota axial e o meio cai no ponto da boca.
        const pontas = linhas.map((s) => s.pts).flatMap((pts) => [pts[0]!, pts[pts.length - 1]!]);
        const naBoca = pontas.filter((q) => {
          const v = delta(q, boca.ponto);
          return Math.abs(dot(v, boca.direcao)) < 2e-5 && Math.abs(dot(v, face.n)) <= face.largura / 2 + 2e-5;
        });
        expect(naBoca.length).toBe(2);
        const meio = { x: (naBoca[0]!.x + naBoca[1]!.x) / 2, y: (naBoca[0]!.y + naBoca[1]!.y) / 2 };
        expect(Math.hypot(meio.x - boca.ponto.x, meio.y - boca.ponto.y)).toBeLessThan(2e-6);
        const laterais = naBoca.map((q) => dot(delta(q, boca.ponto), face.n));
        expect(Math.sign(laterais[0]!)).not.toBe(Math.sign(laterais[1]!));

        // Nenhum ponto dos traços do tubo cai dentro da peça (a bolsa não é atravessada).
        for (const q of pontas) expect(pointInRing(q, fech[0]!.pts)).toBe(false);
      }
    });
  }

  it('o preenchimento do tubo para na boca da peça (não sobra além da redução afunilada)', () => {
    for (const id of ['fam_pvc_esgoto_reducao_excentrica', 'fam_pvc_soldavel_luva_reducao', 'fam_pvc_esgoto_joelho90']) {
      const { p, geo } = cena(CASOS.find((c) => c.id === id)!);
      const tubos = opsDe(p).fills.flatMap((f) => f.polygons).filter((poly) => JSON.stringify(poly[0]) !== JSON.stringify(geo.contorno));
      expect(tubos.length).toBeGreaterThanOrEqual(2);
      // Cada tubo se compara com a boca em que está ligado (a mais próxima do preenchimento dele).
      for (const poly of tubos) {
        const anel = poly[0]!;
        const meio = { x: anel.reduce((t, q) => t + q.x, 0) / anel.length, y: anel.reduce((t, q) => t + q.y, 0) / anel.length };
        const boca = [...geo.bocas].sort((m, n) => Math.hypot(m.ponto.x - meio.x, m.ponto.y - meio.y) - Math.hypot(n.ponto.x - meio.x, n.ponto.y - meio.y))[0]!;
        for (const q of anel) expect(dot(delta(q, boca.ponto), boca.direcao), `${id} ${boca.id}`).toBeGreaterThan(-1e-6);
      }
    }
  });

  it('o limiar do eixo é registrado mesmo abaixo dele, para a aproximação refazer o desenho', () => {
    const { p, geo } = cena(CASOS.find((c) => c.id === 'fam_pvc_esgoto_joelho90')!);
    const limiar = 16 / geo.diametroReferencia;
    const vistos: number[] = [];
    componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { zoom: limiar / 2, limiar: (z) => vistos.push(z) });
    expect(vistos.some((z) => Math.abs(z - limiar) < 1e-9)).toBe(true);
    // Tubos: cada um registra o limiar do próprio diâmetro, também sem o eixo desenhado.
    expect(vistos.filter((z) => z > limiar / 2 + 1e-9).length).toBeGreaterThanOrEqual(3);
  });

  it('joelho 45°/90°: corpo em arco no ângulo real e as duas bolsas mais largas nas pontas', () => {
    for (const [id, , angulo] of [
      ['fam_pvc_esgoto_joelho45', HP, 45],
      ['fam_pvc_esgoto_joelho90', HP, 90],
      ['fam_pvc_soldavel_joelho45', HP, 45],
      ['fam_pvc_soldavel_joelho90', HP, 90],
    ] as const) {
      const caso = CASOS.find((c) => c.id === id)!;
      const { p, geo } = cena(caso);
      const contorno = geo.contorno!;
      expect(contorno.length).toBeGreaterThan(16);
      const [a, b] = geo.bocas;
      const cosseno = a!.direcao.x * b!.direcao.x + a!.direcao.y * b!.direcao.y;
      const dobrado = (Math.PI - Math.acos(Math.max(-1, Math.min(1, cosseno)))) * (180 / Math.PI);
      expect(dobrado).toBeCloseTo(angulo, 6);
      // A peça acompanha o arco: há vértices fora da reta que une as bocas (não é retângulo).
      const dx = b!.ponto.x - a!.ponto.x, dy = b!.ponto.y - a!.ponto.y;
      const l = Math.hypot(dx, dy);
      const foraDaReta = contorno.filter((q) => Math.abs((q.x - a!.ponto.x) * dy - (q.y - a!.ponto.y) * dx) / l > 0.005);
      expect(foraDaReta.length).toBeGreaterThan(4);
      // As duas bolsas: face de cada boca mais larga que o corpo (diâmetro da bolsa > diâmetro nominal da boca).
      const diamCorpo = geo.diametroReferencia;
      expect(diamCorpo).toBeGreaterThan(a!.diametro + 1e-4);
      for (const boca of [a!, b!]) {
        const face = faceDaBoca(contorno, boca);
        expect(face.largura).toBeCloseTo(diamCorpo, 3);
        expect(face.largura).toBeGreaterThan(boca.diametro + 1e-4);
      }
      // O corpo entre as bolsas continua presente (não é só a caixa).
      expect(abertos(opsDe(p))).toHaveLength(4);
    }
  });

  it('redução: afunilamento do diâmetro maior para o menor; excêntrica com um lado reto', () => {
    for (const caso of CASOS.filter((c) => c.tipo === 'reducao')) {
      const { p, geo } = cena(caso);
      const contorno = geo.contorno!;
      expect(contorno).toHaveLength(4);
      expect(fechados(opsDe(p))).toHaveLength(1);
      const [a, b] = geo.bocas;
      const menor = a!.diametro < b!.diametro ? a! : b!;
      const maior = a!.diametro < b!.diametro ? b! : a!;
      const fMaior = faceDaBoca(contorno, maior);
      const fMenor = faceDaBoca(contorno, menor);
      expect(fMaior.largura).toBeGreaterThan(fMenor.largura + 1e-3);
      expect(fMaior.largura).toBeCloseTo(maior.diametro, 3);
      expect(fMenor.largura).toBeCloseTo(menor.diametro, 3);
      if (caso.excentrica) {
        // Um lado da redução excêntrica é reto: a mesma geratriz em diâmetro maior e menor, medida na mesma linha de eixo.
        const n = perp(maior.direcao);
        const latA = contorno
          .filter((q) => Math.abs(dot(delta(q, maior.ponto), maior.direcao)) < 2e-5)
          .map((q) => dot(delta(q, maior.ponto), n));
        const latB = contorno
          .filter((q) => Math.abs(dot(delta(q, menor.ponto), menor.direcao)) < 2e-5)
          .map((q) => dot(delta(q, maior.ponto), n));
        expect(latA).toHaveLength(2);
        expect(latB).toHaveLength(2);
        let menorDiferenca = Infinity;
        for (const x of latA) for (const y of latB) menorDiferenca = Math.min(menorDiferenca, Math.abs(x - y));
        expect(menorDiferenca).toBeLessThan(1e-5);
      }
    }
  });

  it('tê e junção: corpo passante com a saída no ângulo real da peça', () => {
    for (const caso of CASOS.filter((c) => c.tipo === 'te')) {
      const { p, geo } = cena(caso);
      const contorno = geo.contorno!;
      expect(fechados(opsDe(p))).toHaveLength(1);
      expect(contorno.length).toBeGreaterThanOrEqual(8);
      const bocas = geo.bocas;
      let iA = -1, iB = -1, menorDot = 0;
      for (let i = 0; i < bocas.length; i++) {
        for (let j = i + 1; j < bocas.length; j++) {
          const d = bocas[i]!.direcao.x * bocas[j]!.direcao.x + bocas[i]!.direcao.y * bocas[j]!.direcao.y;
          if (d < menorDot) {
            menorDot = d;
            iA = i;
            iB = j;
          }
        }
      }
      expect(iA).toBeGreaterThanOrEqual(0);
      const a = bocas[iA]!, b = bocas[iB]!;
      const ramal = bocas.find((_, k) => k !== iA && k !== iB)!;
      // Corrida passante nas duas bocas opostas.
      const fA = faceDaBoca(contorno, a);
      const fB = faceDaBoca(contorno, b);
      expect(fA.largura).toBeGreaterThan(a.diametro * 0.8);
      expect(fB.largura).toBeGreaterThan(b.diametro * 0.8);
      // Saída no ângulo real: direção do ramal em relação à corrida.
      const eixo = { x: a.direcao.x - b.direcao.x, y: a.direcao.y - b.direcao.y };
      const l = Math.hypot(eixo.x, eixo.y);
      const cosseno = Math.abs((ramal.direcao.x * eixo.x + ramal.direcao.y * eixo.y) / l);
      const graus = (Math.acos(Math.min(1, cosseno)) * 180) / Math.PI;
      expect(graus).toBeCloseTo(caso.angulo!, 4);
      const fRamal = faceDaBoca(contorno, ramal);
      expect(fRamal.largura).toBeGreaterThan(ramal.diametro * 0.8);
      // O ramal se afasta da linha da corrida (há corpo saindo no ângulo real).
      const ux = eixo.x / l, uy = eixo.y / l;
      const dist = Math.abs((ramal.ponto.x - a.ponto.x) * uy - (ramal.ponto.y - a.ponto.y) * ux);
      expect(dist).toBeGreaterThan(Math.min(a.diametro, b.diametro) * 0.4);
    }
  });
});

describe('conexões de tubo: mesmo gerador na folha e cache com 400 peças', () => {
  it('a folha (escala 1:50 e 1:100) usa o mesmo contorno da tela', () => {
    const { p } = cena(CASOS[0]!);
    const tela = fechados(componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined));
    for (const escala of [50, 100]) {
      const folha = componentsPlanOps(p, p.levels[0]!.id, LIGHT, undefined, false, 'medium', false, { escala });
      const c = folha.strokes.filter((s) => s.closed);
      expect(c).toHaveLength(1);
      expect(c[0]!.pts.map((q) => [q.x, q.y])).toEqual(tela[0]!.pts.map((q) => [q.x, q.y]));
    }
  });

  it('400 conexões: calcula uma vez, cacheia e mover/inserir só recalcula a peça alterada', () => {
    const p = createEmptyProject('hidro-simbolos-400');
    p.componentFamilies = {};
    const idsBase = ['fam_pvc_esgoto_joelho45', 'fam_pvc_esgoto_reducao_excentrica', 'fam_pvc_esgoto_te', 'fam_pvc_esgoto_juncao45', 'fam_pvc_soldavel_joelho90'];
    for (const id of idsBase) p.componentFamilies[id] = familiaDe(id);
    const ids: string[] = [];
    for (let i = 0; i < 400; i++) {
      const fid = idsBase[i % idsBase.length]!;
      const f = p.componentFamilies[fid]!;
      const c: Component = {
        id: `c${i}`, kind: 'component', familyId: fid, typeId: f.tipoPadrao ?? null, levelId: p.levels[0]!.id,
        order: i + 1, x: (i % 20) * 2, y: Math.floor(i / 20) * 2, z: 0.5, rotation: 0, mirrored: false, mark: `c${i}`,
        inclinacao: HP,
      };
      p.elements[c.id] = c;
      ids.push(c.id);
    }
    const store = new ProjectStore(p);
    const ops = () => componentsPlanOps(store.project, store.project.levels[0]!.id, LIGHT, undefined);

    zerarEstatisticasTuboPlanta();
    const t0 = performance.now();
    const inicial = ops();
    const msFrio = performance.now() - t0;
    expect(fechados(inicial)).toHaveLength(400);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 400, acertos: 0 });
    expect(msFrio).toBeLessThan(15000);

    zerarEstatisticasTuboPlanta();
    const t1 = performance.now();
    for (let k = 0; k < 20; k++) expect(fechados(ops())).toHaveLength(400);
    const msQuente = performance.now() - t1;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 0, acertos: 400 * 20 });
    expect(msQuente).toBeLessThan(5000);

    // Mover uma peça: só ela recalcula; os outros 399 continuam em cache.
    zerarEstatisticasTuboPlanta();
    const antes = new Map(ids.map((id) => [id, store.project.elements[id]!]));
    const t2 = performance.now();
    store.exec({ type: 'transform', ids: [ids[0]!], transform: { kind: 'translate', d: { x: 0.5, y: 0.25 } } });
    expect(fechados(ops())).toHaveLength(400);
    const msMover = performance.now() - t2;
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 399 });
    for (let i = 1; i < ids.length; i++) expect(store.project.elements[ids[i]!]).toBe(antes.get(ids[i]!));
    expect(msMover).toBeLessThan(3000);

    // Inserir uma peça nova: só a nova recalcula.
    zerarEstatisticasTuboPlanta();
    const fNovo = store.project.componentFamilies!['fam_pvc_esgoto_te']!;
    const novo: Component = {
      id: 'cNovo', kind: 'component', familyId: 'fam_pvc_esgoto_te', typeId: fNovo.tipoPadrao ?? null, levelId: store.project.levels[0]!.id,
      order: 401, x: 50, y: 50, z: 0.5, rotation: 0, mirrored: false, mark: 'cNovo', inclinacao: HP,
    };
    store.exec({ type: 'addComponent', component: novo });
    expect(fechados(ops())).toHaveLength(401);
    expect(estatisticasTuboPlanta()).toEqual({ calculos: 1, acertos: 400 });

    // Desfazer e refazer a inserção também preserva os demais.
    zerarEstatisticasTuboPlanta();
    store.undo();
    expect(fechados(ops())).toHaveLength(400);
    expect(estatisticasTuboPlanta().calculos).toBeLessThanOrEqual(1);
    expect(estatisticasTuboPlanta().acertos).toBeGreaterThanOrEqual(399);

    console.log(`[hidro-simbolos] 400 conexões: frio ${msFrio.toFixed(1)} ms; 20 quadros em cache ${msQuente.toFixed(1)} ms; mover ${msMover.toFixed(1)} ms`);
  }, 60_000);
});
