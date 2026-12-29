import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isComponent, isCurtainType, isOpening, isWall, migrateProject, type Component, type Project } from '@hestia/model';
import { extremosDoTubo } from '@hestia/tools';

/**
 * Casa-exemplo com elétrica: todo trecho de eletroduto corre embutido (laje, piso, forro ou parede de alvenaria; pele de vidro
 * não embute) e todo ponto de circuito continua ligado a um quadro. A conferência é própria deste teste, não a do traçado.
 * Folga de 2 cm: face da caixa e encontro de paredes; a amostragem é a cada 2,5 cm.
 */
const FOLGA = 0.02;
const PASSO = 0.025;
/** Raio do eletroduto DN20: correndo na linha do peitoril ou da verga, meio tubo fica dentro do vão. */
const RAIO = 0.01;
type P = { x: number; y: number };
const bruto = readFileSync(new URL('../modelos/casa-vitrine-eletrica.hestia.json', import.meta.url), 'utf8');
const projeto = migrateProject(JSON.parse(bruto)) as Project;

/** O que o teste lê de laje, piso e forro. */
type Plano = { kind: string; typeId: string; levelId: string; heightOffset: number; boundary: P[]; holes?: P[][] };
const dentroDe = (q: P, anel: readonly P[]): boolean => {
  let dentro = false;
  for (let i = 0; i < anel.length; i++) {
    const a = anel[i]!, b = anel[(i + 1) % anel.length]!;
    if ((a.y > q.y) !== (b.y > q.y) && q.x < a.x + ((q.y - a.y) * (b.x - a.x)) / (b.y - a.y)) dentro = !dentro;
  }
  return dentro;
};
const naBorda = (q: P, anel: readonly P[]): boolean => anel.some((a, i) => distancia(q, a, anel[(i + 1) % anel.length]!).d <= FOLGA);
function distancia(q: P, a: P, b: P): { d: number; s: number; len: number } {
  const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
  const s = ((q.x - a.x) * dx + (q.y - a.y) * dy) / len;
  const t = Math.max(0, Math.min(len, s)) / len;
  return { d: Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy), s, len };
}

function construcao(p: Project): (q: P, z: number) => boolean {
  const nivel = (id: string): number => p.levels.find((l) => l.id === id)!.elevation;
  type Placa = { anel: P[]; furos: P[][]; z0: number; z1: number };
  const placas: Placa[] = [];
  for (const e of Object.values(p.elements) as unknown as Plano[]) {
    if (e.kind === 'slab' || e.kind === 'floor') {
      const tipo = (e.kind === 'slab' ? p.slabTypes : p.floorTypes)[e.typeId]!;
      if (!tipo.layers.some((l) => l.function === 'structure')) continue;
      const topo = nivel(e.levelId) + e.heightOffset;
      placas.push({ anel: e.boundary, furos: e.holes ?? [], z0: topo - tipo.layers.reduce((s: number, l: { thickness: number }) => s + l.thickness, 0), z1: topo });
    }
  }
  // Forro: do plano do forro até a face de baixo da placa de cima.
  for (const e of Object.values(p.elements) as unknown as Plano[]) {
    if (e.kind !== 'ceiling') continue;
    const z0 = nivel(e.levelId) + e.heightOffset;
    const acima = placas.filter((s) => s.z0 >= z0 && s.z0 - z0 < 0.6 && dentroDe(e.boundary[0]!, s.anel)).map((s) => s.z0);
    const tipo = p.ceilingTypes[e.typeId]!;
    placas.push({ anel: e.boundary, furos: [], z0, z1: acima.length ? Math.min(...acima) : z0 + tipo.layers.reduce((s, l) => s + l.thickness, 0) });
  }
  const paredes = Object.values(p.elements).filter(isWall).filter((w) => !isCurtainType(p.wallTypes[w.typeId])).map((w) => {
    const z0 = nivel(w.levelId) + (w.baseOffset ?? 0);
    const z1 = w.topLevelId ? nivel(w.topLevelId) + (w.topOffset ?? 0) : z0 + (w.height ?? p.defaults.wallHeight);
    const meia = p.wallTypes[w.typeId]!.layers.reduce((s, l) => s + l.thickness, 0) / 2;
    const vaos = Object.values(p.elements).filter(isOpening).filter((o) => o.hostId === w.id).map((o) => {
      const t = p.openingTypes[o.typeId]!;
      const v0 = nivel(w.levelId) + (o.sillOverride ?? t.sill ?? 0);
      return { s: o.offset, meia: (t.width ?? 0.8) / 2, z0: v0, z1: v0 + (o.heightOverride ?? t.height ?? 2.1) };
    });
    return { w, z0, z1, meia, vaos };
  });
  return (q, z) => {
    for (const s of placas) {
      if (z < s.z0 - FOLGA || z > s.z1 + FOLGA) continue;
      if ((dentroDe(q, s.anel) || naBorda(q, s.anel)) && !s.furos.some((h) => dentroDe(q, h) && !naBorda(q, h))) return true;
    }
    for (const { w, z0, z1, meia, vaos } of paredes) {
      if (z < z0 - FOLGA || z > z1 + FOLGA) continue;
      const { d, s } = distancia(q, w.a, w.b);
      if (d > meia + FOLGA) continue;
      if (!vaos.some((v) => Math.abs(s - v.s) < v.meia - FOLGA && z > v.z0 - RAIO && z < v.z1 + RAIO)) return true;
    }
    return false;
  };
}

const componentes = Object.values(projeto.elements).filter(isComponent) as Component[];
const categoria = (c: Component): string => String(projeto.componentFamilies?.[c.familyId]?.categoria);
const eletrodutos = componentes.filter((c) => categoria(c) === 'eletroduto');

describe('casa-vitrine com elétrica', () => {
  it('todo trecho de eletroduto está dentro de laje, piso, forro ou parede', () => {
    const dentro = construcao(projeto);
    const fora: string[] = [];
    for (const c of eletrodutos) {
      const ext = extremosDoTubo(projeto, c)!;
      const z = projeto.levels.find((l) => l.id === c.levelId)!.elevation;
      const { a, b } = ext;
      const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / PASSO));
      let soltos = 0, onde = '';
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const q = { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t };
        const za = z + a[2] + (b[2] - a[2]) * t;
        if (!dentro(q, za)) { soltos++; onde ||= `${q.x.toFixed(2)},${q.y.toFixed(2)},${za.toFixed(2)}`; }
      }
      if (soltos) fora.push(`${c.id} ${c.levelId} ${(soltos * PASSO).toFixed(2)} m a partir de ${onde}`);
    }
    expect(eletrodutos.length).toBeGreaterThan(0);
    expect(fora).toEqual([]);
  });

  it('todo ponto elétrico (tomada, interruptor, caixa, quadro, arandela) se apoia em parede, piso, laje ou forro', () => {
    const dentro = construcao(projeto);
    // A arandela é um corpo saliente: quem embute é a caixa dela, conferida junto, e ela fica encostada na caixa.
    for (const a of componentes.filter((c) => /arandela/.test(c.familyId))) {
      const cx = projeto.elements[a.caixaId ?? ''] as Component | undefined;
      expect(cx, a.id).toBeDefined();
      expect(Math.hypot(cx!.x - a.x, cx!.y - a.y), a.id).toBeLessThan(0.1);
    }
    const pontos = componentes.filter((c) => categoria(c) === 'dispositivo_eletrico');
    const soltos = pontos.filter((c) => {
      const z = projeto.levels.find((l) => l.id === c.levelId)!.elevation + c.z + ((c.values?.hInst as number | undefined) ?? 0) / 1000;
      return !dentro({ x: c.x, y: c.y }, z);
    });
    expect(pontos.length).toBeGreaterThan(150);
    expect(soltos.map((c) => `${c.id} ${c.familyId} ${c.x.toFixed(2)},${c.y.toFixed(2)}`)).toEqual([]);
  });

  it('nenhum aparelho embutido em parede cai dentro de um vão', () => {
    const noVao = componentes.filter((c) => {
      if (c.hospedeiro?.tipo !== 'parede') return false;
      const { id, aoLongo } = c.hospedeiro as { id: string; aoLongo: number };
      const z = ((c.values?.hInst as number | undefined) ?? 0) / 1000;
      return Object.values(projeto.elements).filter(isOpening).some((o) => {
        const t = projeto.openingTypes[o.typeId]!;
        const peitoril = o.sillOverride ?? t.sill ?? 0;
        return o.hostId === id && Math.abs(aoLongo - o.offset) < (t.width ?? 0.8) / 2 && z > peitoril && z < peitoril + (o.heightOverride ?? t.height ?? 2.1);
      });
    });
    expect(noVao.map((c) => c.id)).toEqual([]);
  });

  it('nenhuma caixa ou aparelho está hospedado em pele de vidro', () => {
    const naPele = componentes.filter((c) => {
      const h = c.hospedeiro?.tipo === 'parede' ? projeto.elements[c.hospedeiro.id] : undefined;
      return isWall(h) && isCurtainType(projeto.wallTypes[h.typeId]);
    });
    expect(naPele.map((c) => `${c.id} ${c.familyId}`)).toEqual([]);
  });

  it('todo ponto de circuito está ligado a um quadro', () => {
    const vistos = new Set<string>();
    const fila = componentes.filter((c) => /quadro_distribuicao/.test(c.familyId)).map((c) => c.id);
    while (fila.length) {
      const id = fila.pop()!;
      if (vistos.has(id)) continue;
      vistos.add(id);
      for (const l of Object.values((projeto.elements[id] as Component | undefined)?.ligacoes ?? {})) fila.push(l.componenteId);
    }
    const no = (id: string): string => { const c = projeto.elements[id] as Component; return c.caixaId && projeto.elements[c.caixaId] ? c.caixaId : id; };
    const soltos = Object.values(projeto.circuitosEletricos ?? {}).flatMap((c) => c.pontos.map((q) => no(q.componenteId))).filter((id) => !vistos.has(id));
    // MV-154 é o abajur de pé: a boca dele fica a 1,78 m, no ar; liga-se por plugue numa tomada, não por eletroduto embutido.
    // Já não tinha eletroduto antes da correção da rede.
    expect([...new Set(soltos)]).toEqual(['MV-154']);
  });
});
