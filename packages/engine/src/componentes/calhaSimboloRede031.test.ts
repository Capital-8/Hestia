import { createEmptyProject, familiaDaBiblioteca, matrizDoComponente, tentar, type Component, type Familia, type Project } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { malhaDosCorpos } from './corposMalha.ts';
import { resolverComponente } from './instancia.ts';
import { ligacaoNoMundo } from './ligacoesEncaixe.ts';
import { posicionarConexao } from './posicaoConexao.ts';
import { resolverFamilia } from './resolver.ts';
import type { PrimitivoResolvido } from './corposTipos.ts';
import { resolverSimbolos } from './simbolosResolvidos.ts';
import { trechoDeTubo } from './orientarSegmento.ts';

type V3 = [number, number, number];

function familia(id: string): Familia {
  const f = familiaDaBiblioteca(id);
  if (!f) throw new Error(`família ausente: ${id}`);
  return f;
}

function ambiente(f: Familia, extra: Record<string, number> = {}): Record<string, number | string | boolean> {
  const tipo = f.tipos.find((t) => t.id === f.tipoPadrao) ?? f.tipos[0];
  const env: Record<string, number | string | boolean> = {};
  for (const p of f.parametros) env[p.id] = extra[p.id] ?? tipo?.valores[p.id] ?? p.padrao;
  for (let r = 0; r <= f.parametros.length; r++) {
    for (const p of f.parametros) {
      if (p.formula === undefined) continue;
      const x = tentar(p.formula, env);
      if (x.ok && typeof x.valor === 'number') env[p.id] = x.valor;
    }
  }
  return env;
}

function planPonto(c: Component, u: number, v: number): [number, number] {
  const cos = Math.cos(c.rotation), sen = Math.sin(c.rotation);
  const su = c.mirrored ? -u : u;
  return [c.x + su * cos - v * sen, c.y + su * sen + v * cos];
}

function pontosPrim(prim: PrimitivoResolvido): Array<[number, number]> {
  if (prim.tipo === 'linha') return [prim.de, prim.ate];
  if (prim.tipo === 'polilinha') return prim.fechada ? [...prim.pontos, prim.pontos[0]!] : prim.pontos;
  if (prim.tipo === 'mascara') return prim.pontos;
  if (prim.tipo === 'circulo') {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 48; i++) {
      const a = (2 * Math.PI * i) / 48;
      pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
    }
    return pts;
  }
  if (prim.tipo === 'arco') {
    const pts: Array<[number, number]> = [];
    for (let i = 0; i <= 48; i++) {
      const a = prim.inicioRad + ((prim.fimRad - prim.inicioRad) * i) / 48;
      pts.push([prim.centro[0] + prim.raio * Math.cos(a), prim.centro[1] + prim.raio * Math.sin(a)]);
    }
    return pts;
  }
  return [];
}

function caixaSimboloMundo(f: Familia, c: Component): [number, number, number, number] {
  const env = ambiente(f, c.values as Record<string, number>);
  const r = resolverSimbolos(f, env);
  const pts: Array<[number, number]> = [];
  for (const s of r.simbolos) {
    if (!s.vistas.includes('planta') || s.plano !== 'xy') continue;
    for (const prim of s.primitivos) for (const [u, v] of pontosPrim(prim)) if (prim.tipo !== 'texto') pts.push(planPonto(c, u, v));
  }
  expect(pts.length).toBeGreaterThan(0);
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
}

function caixaCorpoMundo(p: Project, c: Component): [number, number, number, number] {
  const res = resolverComponente(p, c);
  const malha = malhaDosCorpos(res.corpos ?? []);
  expect(malha.erros).toEqual([]);
  const m = matrizDoComponente(c);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  const pos = malha.solidas.positions;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i]!, y = pos[i + 1]!, z = pos[i + 2]!;
    const wx = m[0]! * x + m[4]! * y + m[8]! * z + m[12]!;
    const wy = m[1]! * x + m[5]! * y + m[9]! * z + m[13]!;
    x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); y0 = Math.min(y0, wy); y1 = Math.max(y1, wy);
  }
  return [x0, x1, y0, y1];
}

const TOL = 0.02;

describe('calhas e leitos: símbolo de planta e corpo 3D coincidem na rede instalada', () => {
  function conferirSimboloCorpo(p: Project, c: Component, f: Familia): void {
    const s = caixaSimboloMundo(f, c);
    const b = caixaCorpoMundo(p, c);
    expect(Math.abs(s[0] - b[0]), `${c.familyId} x0 símbolo ${s[0]} corpo ${b[0]}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(s[1] - b[1]), `${c.familyId} x1 símbolo ${s[1]} corpo ${b[1]}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(s[2] - b[2]), `${c.familyId} y0 símbolo ${s[2]} corpo ${b[2]}`).toBeLessThanOrEqual(TOL);
    expect(Math.abs(s[3] - b[3]), `${c.familyId} y1 símbolo ${s[3]} corpo ${b[3]}`).toBeLessThanOrEqual(TOL);
  }

  function componenteDeConexao(
    p: Project,
    id: string,
    familiaId: string,
    ponto: V3,
    tipo: 'curva90' | 'curva45' | 'te',
    dirs: V3[],
    valores: Record<string, number>,
  ): Component {
    const f = familia(familiaId);
    p.componentFamilies![familiaId] = structuredClone(f);
    const pos = posicionarConexao(f, ponto, { tipo, familiaId, direcoes: dirs, diametros: dirs.map(() => 100), valores });
    expect(pos, `${familiaId} posiciona`).not.toBeNull();
    const c: Component = {
      id, kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0', order: 1,
      x: pos!.x, y: pos!.y, z: pos!.z, rotation: pos!.rotation, inclinacao: pos!.inclinacao,
      mirrored: false, values: pos!.values, mark: id,
    };
    p.elements[id] = c;
    return c;
  }

  const CASOS: ReadonlyArray<{ nome: string; familiaId: string; tipo: 'curva90' | 'curva45' | 'te'; dirs: V3[] }> = [
    { nome: 'curva 90 lisa', familiaId: 'fam_eletrocalha_curva', tipo: 'curva90', dirs: [[-1, 0, 0], [0, 1, 0]] },
    { nome: 'curva 45 perfurada', familiaId: 'fam_eletrocalha_perfurada_curva45', tipo: 'curva45', dirs: [[-1, 0, 0], [Math.SQRT1_2, Math.SQRT1_2, 0]] },
    { nome: 'tê do leito', familiaId: 'fam_leito_cabos_te', tipo: 'te', dirs: [[1, 0, 0], [-1, 0, 0], [0, 1, 0]] },
    { nome: 'cruzamento perfurado', familiaId: 'fam_eletrocalha_perfurada_cruzamento', tipo: 'te', dirs: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]] },
  ];

  for (const caso of CASOS) {
    it(`${caso.nome}: liga nos trechos retos sem vão nem giro e o símbolo acompanha o corpo`, () => {
      const p = createEmptyProject('rede');
      p.componentFamilies = {};
      const node: V3 = [3, 2, 0.5];
      const conexao = componenteDeConexao(p, 'peca', caso.familiaId, node, caso.tipo, caso.dirs, { P: 100, A: 50 });
      const famPeca = familia(caso.familiaId);
      const res = resolverComponente(p, conexao);
      conferirSimboloCorpo(p, conexao, famPeca);
      const fReta = familia('fam_eletrocalha_perfurada_reta');
      p.componentFamilies![fReta.id] = structuredClone(fReta);
      const portas = (res.ligacoes ?? []).map((l) => ligacaoNoMundo(l, conexao));
      expect(portas.length).toBe(caso.dirs.length);
      portas.forEach((porta, k) => {
        const dir = porta.direcaoMundo as V3;
        const from: V3 = [porta.posicaoMundo[0] + dir[0] * 1.5, porta.posicaoMundo[1] + dir[1] * 1.5, porta.posicaoMundo[2] + dir[2] * 1.5];
        const to: V3 = [porta.posicaoMundo[0], porta.posicaoMundo[1], porta.posicaoMundo[2]];
        const reta = trechoDeTubo(from, to, fReta, 100, { id: `r${k}`, levelId: 'lv_0', valores: { P: 100, A: 50 } })!;
        expect(reta).not.toBeNull();
        p.elements[reta.id] = reta;
        const resR = resolverComponente(p, reta);
        const lb = (resR.ligacoes ?? []).find((l) => l.id === 'b')!;
        const wb = ligacaoNoMundo(lb, reta);
        const gap = Math.hypot(wb.posicaoMundo[0] - porta.posicaoMundo[0], wb.posicaoMundo[1] - porta.posicaoMundo[1], wb.posicaoMundo[2] - porta.posicaoMundo[2]);
        expect(gap, `${caso.nome} porta ${porta.id} vão`).toBeLessThan(1e-3);
        const giro = dir[0] * wb.direcaoMundo[0] + dir[1] * wb.direcaoMundo[1] + dir[2] * wb.direcaoMundo[2];
        expect(giro, `${caso.nome} porta ${porta.id} sentido`).toBeLessThan(-0.999);
        conferirSimboloCorpo(p, reta, fReta);
      });
    });
  }

  it('a peça instalada mantém o corpo no plano horizontal e a abertura para cima', () => {
    const p = createEmptyProject('rede-plano');
    p.componentFamilies = {};
    const c = componenteDeConexao(p, 'peca', 'fam_eletrocalha_curva', [3, 2, 0.5], 'curva90', [[-1, 0, 0], [0, 1, 0]], { P: 100, A: 50 });
    const r = resolverComponente(p, c);
    const cc = r.caixaCorpos!;
    const m = matrizDoComponente(c);
    const zs: number[] = [];
    for (const x of [cc.min[0], cc.max[0]]) for (const y of [cc.min[1], cc.max[1]]) for (const z of [cc.min[2], cc.max[2]]) {
      zs.push(m[2]! * x + m[6]! * y + m[10]! * z + m[14]!);
    }
    expect(Math.max(...zs) - Math.min(...zs)).toBeCloseTo(0.05, 6);
  });
});

describe('projeto salvo antes não muda de posição (o corpo e as ligações não mudaram)', () => {
  it('caixas dos corpos e ligações literais das famílias corrigidas permanecem iguais', () => {
    const curvas = ['fam_eletrocalha_curva', 'fam_eletrocalha_perfurada_curva', 'fam_leito_cabos_curva'];
    for (const id of curvas) {
      const r = resolverFamilia(familia(id), { tipoId: 'l100' });
      const c = r.caixaCorpos!;
      expect([c.min[0], c.max[0]].map((v) => Math.round(v * 1000))).toEqual([-50, 200]);
      expect([c.min[1], c.max[1]].map((v) => Math.round(v * 1000))).toEqual([-25, 25]);
      expect([c.min[2], c.max[2]].map((v) => Math.round(v * 1000))).toEqual([0, 250]);
      expect(r.ligacoes?.map((l) => l.id)).toEqual(['a', 'b']);
    }
    const te = resolverFamilia(familia('fam_leito_cabos_te'), { tipoId: 'c100x50' });
    expect([te.caixaCorpos!.min[0], te.caixaCorpos!.max[0]].map((v) => Math.round(v * 1000))).toEqual([-50, 200]);
    expect([te.caixaCorpos!.min[2], te.caixaCorpos!.max[2]].map((v) => Math.round(v * 1000))).toEqual([-200, 200]);
  });
});
