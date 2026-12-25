import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { importIfc } from '@hestia/io';
import {
  atribuicoesDeMarcasTabelaFerros,
  barrasDoElemento,
  elementosEstruturaisComArmadura,
  migrateProject,
  pesoAcoKgPorMetro,
  tabelaFerrosDoProjeto,
  type Project,
} from '@hestia/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { projectIfc } from './ifcExport.ts';

/*
 * Armadura no IFC: na casa estrutural, o que sai como IfcReinforcingBar é o mesmo da tabela de ferros (quantidade,
 * comprimento e peso por bitola), no lugar certo (dentro do concreto do elemento) e sem duplicar na reimportação.
 */

type P3 = [number, number, number];

interface Ent {
  type: string;
  args: string[];
}

/** Separa os argumentos de primeiro nível de um registro STEP. */
function argumentos(s: string): string[] {
  const out: string[] = [];
  let nivel = 0;
  let aspas = false;
  let ini = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "'") aspas = !aspas;
    else if (aspas) continue;
    else if (ch === '(') nivel++;
    else if (ch === ')') nivel--;
    else if (ch === ',' && nivel === 0) {
      out.push(s.slice(ini, i));
      ini = i + 1;
    }
  }
  out.push(s.slice(ini));
  return out;
}

function lerStep(texto: string): Map<number, Ent> {
  const m = new Map<number, Ent>();
  for (const r of texto.matchAll(/^#(\d+)=([A-Z0-9]+)\((.*)\);$/gm)) m.set(Number(r[1]), { type: r[2]!, args: argumentos(r[3]!) });
  return m;
}

const refs = (s: string): number[] => [...s.matchAll(/#(\d+)/g)].map((r) => Number(r[1]));
const nums = (s: string): number[] => s.replace(/[()]/g, '').split(',').map(Number);
const cruz = (a: P3, b: P3): P3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

interface Caixa {
  min: P3;
  max: P3;
}
const vazia = (): Caixa => ({ min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
function incluir(c: Caixa, p: P3): void {
  for (let k = 0; k < 3; k++) {
    c.min[k] = Math.min(c.min[k]!, p[k]!);
    c.max[k] = Math.max(c.max[k]!, p[k]!);
  }
}

class Arquivo {
  readonly e: Map<number, Ent>;
  constructor(texto: string) {
    this.e = lerStep(texto);
  }
  de(tipo: string): [number, Ent][] {
    return [...this.e].filter(([, x]) => x.type === tipo);
  }
  get(s: string): Ent {
    return this.e.get(refs(s)[0]!)!;
  }
  ponto(s: string): P3 {
    const [x = 0, y = 0, z = 0] = nums(this.get(s).args[0]!);
    return [x, y, z];
  }
  /** Leva um ponto do sistema do IfcAxis2Placement3D ao de fora. */
  eixo(s: string, p: P3): P3 {
    const a = this.get(s).args;
    const o = this.ponto(a[0]!);
    const z: P3 = a[1] && a[1] !== '$' ? (nums(this.get(a[1]).args[0]!) as P3) : [0, 0, 1];
    const x: P3 = a[2] && a[2] !== '$' ? (nums(this.get(a[2]).args[0]!) as P3) : [1, 0, 0];
    const y = cruz(z, x);
    return [0, 1, 2].map((k) => o[k]! + p[0] * x[k]! + p[1] * y[k]! + p[2] * z[k]!) as P3;
  }
  /** Ponto local de um produto em coordenadas do modelo (percorre a cadeia de IfcLocalPlacement). */
  mundo(lugar: string, p: P3): P3 {
    const a = this.get(lugar).args;
    const q = this.eixo(a[1]!, p);
    return a[0] === '$' ? q : this.mundo(a[0]!, q);
  }
  /** Pontos do corpo de um item de representação, no sistema do produto. */
  pontosDoItem(id: number): P3[] {
    const it = this.e.get(id)!;
    if (it.type === 'IFCEXTRUDEDAREASOLID') {
      const [perfil, posicao, dir, altura] = it.args as [string, string, string, string];
      const d = nums(this.get(dir).args[0]!) as P3;
      const base = this.perfil(this.get(perfil));
      return base.flatMap((p) => {
        const topo: P3 = [p[0] + d[0] * Number(altura), p[1] + d[1] * Number(altura), d[2] * Number(altura)];
        return posicao === '$' ? [p, topo] : [this.eixo(posicao, p), this.eixo(posicao, topo)];
      });
    }
    if (it.type === 'IFCCARTESIANPOINTLIST2D') {
      const v = nums(it.args[0]!);
      return Array.from({ length: v.length / 2 }, (_, i) => [v[i * 2]!, v[i * 2 + 1]!, 0] as P3);
    }
    if (it.type === 'IFCCARTESIANPOINTLIST3D') {
      const v = nums(it.args[0]!);
      return Array.from({ length: v.length / 3 }, (_, i) => [v[i * 3]!, v[i * 3 + 1]!, v[i * 3 + 2]!] as P3);
    }
    if (it.type === 'IFCCARTESIANPOINT') {
      const [x = 0, y = 0, z = 0] = nums(it.args[0]!);
      return [[x, y, z]];
    }
    return it.args.flatMap((a) => refs(a)).flatMap((r) => this.pontosDoItem(r));
  }
  perfil(p: Ent): P3[] {
    if (p.type === 'IFCRECTANGLEPROFILEDEF' || p.type === 'IFCCIRCLEPROFILEDEF') {
      const c = p.args[2] === '$' ? [0, 0] : nums(this.get(this.get(p.args[2]!).args[0]!).args[0]!);
      const hx = p.type === 'IFCCIRCLEPROFILEDEF' ? Number(p.args[3]) : Number(p.args[3]) / 2;
      const hy = p.type === 'IFCCIRCLEPROFILEDEF' ? Number(p.args[3]) : Number(p.args[4]) / 2;
      // Retângulo girado: cobre pelo círculo circunscrito (folga só na direção do giro).
      const r = p.args[2] !== '$' && this.get(p.args[2]!).args[1] !== '$' ? Math.hypot(hx, hy) : null;
      const [rx, ry] = r === null ? [hx, hy] : [r, r];
      return [[c[0]! - rx!, c[1]! - ry!, 0], [c[0]! + rx!, c[1]! - ry!, 0], [c[0]! + rx!, c[1]! + ry!, 0], [c[0]! - rx!, c[1]! + ry!, 0]];
    }
    return refs(p.args[2]!).flatMap((r) => this.pontosDoItem(r));
  }
  /** Caixa envolvente (modelo) do produto e das partes agregadas que não são armadura. */
  caixaDoConcreto(produto: number): Caixa {
    const caixa = vazia();
    const visitar = (id: number): void => {
      const x = this.e.get(id)!;
      if (x.type === 'IFCREINFORCINGBAR') return;
      const forma = x.args[6];
      if (forma && forma !== '$') {
        for (const rep of refs(this.get(forma).args[2]!)) {
          for (const item of refs(this.e.get(rep)!.args[3]!)) for (const p of this.pontosDoItem(item)) incluir(caixa, this.mundo(x.args[5]!, p));
        }
      }
      for (const [, rel] of this.de('IFCRELAGGREGATES')) if (refs(rel.args[4]!)[0] === id) refs(rel.args[5]!).forEach(visitar);
    };
    visitar(produto);
    return caixa;
  }
  /** Linha de centro (modelo) de uma barra exportada como representação mapeada. */
  eixoDaBarra(barra: Ent): { pontos: P3[]; raio: number } {
    const rep = this.get(refs(this.get(barra.args[6]!).args[2]!).map((r) => `#${r}`)[0]!);
    const mapa = this.get(this.get(rep.args[3]!).args[0]!);
    const solido = this.get(this.get(mapa.args[1]!).args[3]!);
    const curva = this.get(solido.args[0]!);
    const pontos = this.pontosDoItem(refs(curva.args[0]!)[0]!);
    return { pontos: pontos.map((p) => this.mundo(barra.args[5]!, p)), raio: Number(solido.args[1]) };
  }
}

const TIPOS_HOSPEDEIROS = ['IFCCOLUMN', 'IFCBEAM', 'IFCSLAB', 'IFCFOOTING', 'IFCPILE', 'IFCSTAIR', 'IFCRAMP', 'IFCWALL'];

describe('armadura da casa estrutural no IFC', () => {
  let projeto: Project;
  let ifc: Arquivo;
  let texto: string;

  beforeAll(() => {
    const url = new URL('../../../../modelos/casa-vitrine-estrutural.hestia.json', import.meta.url);
    projeto = migrateProject(JSON.parse(readFileSync(fileURLToPath(url), 'utf8')));
    texto = projectIfc(projeto, new Date('2026-01-01T00:00:00Z'), 'pt');
    ifc = new Arquivo(texto);
  }, 120_000);

  it('sai uma barra por barra gerada, com tipo por posição, nome e aço', () => {
    const esperadas = elementosEstruturaisComArmadura(projeto).reduce((s, e) => s + barrasDoElemento(projeto, e.id).length, 0);
    const barras = ifc.de('IFCREINFORCINGBAR');
    expect(esperadas).toBeGreaterThan(0);
    expect(barras).toHaveLength(esperadas);
    // Todo elemento com armadura está na tabela (marcado): senão a comparação de totais abaixo não cobre tudo.
    expect(atribuicoesDeMarcasTabelaFerros(projeto)).toEqual([]);
    const tipadas = ifc.de('IFCRELDEFINESBYTYPE').filter(([, r]) => ifc.get(r.args[5]!).type === 'IFCREINFORCINGBARTYPE');
    expect(tipadas.flatMap(([, r]) => refs(r.args[4]!))).toHaveLength(esperadas);
    for (const [, b] of barras) expect(b.args[2]).toMatch(/^'N\d+ /);
    // A classe do aço de cada barra vai no conjunto de propriedades (o atributo da ocorrência é obsoleto).
    const comAco = ifc.de('IFCRELDEFINESBYPROPERTIES').filter(([, r]) => ifc.get(r.args[5]!).args[2] === "'Hestia_Armadura'").flatMap(([, r]) => refs(r.args[4]!));
    const classes = elementosEstruturaisComArmadura(projeto).flatMap((e) => barrasDoElemento(projeto, e.id)).filter((b) => b.material);
    expect(comAco).toHaveLength(classes.length);
    for (const [, b] of barras) expect(b.args[8]).toBe('$');
  });

  it('quantidade, comprimento e peso por bitola iguais aos da tabela de ferros (até 0,1%)', () => {
    const tabela = tabelaFerrosDoProjeto(projeto);
    const doIfc = new Map<number, { n: number; m: number }>();
    for (const [, rel] of ifc.de('IFCRELDEFINESBYTYPE')) {
      const tipo = ifc.get(rel.args[5]!);
      if (tipo.type !== 'IFCREINFORCINGBARTYPE') continue;
      const mm = Math.round(Number(tipo.args[10]) * 1e4) / 10;
      const n = refs(rel.args[4]!).length;
      const atual = doIfc.get(mm) ?? { n: 0, m: 0 };
      doIfc.set(mm, { n: atual.n + n, m: atual.m + n * Number(tipo.args[12]) });
    }
    const daTabela = new Map<number, { n: number; m: number; kg: number }>();
    for (const l of tabela.linhas) {
      const atual = daTabela.get(l.bitolaMm) ?? { n: 0, m: 0, kg: 0 };
      daTabela.set(l.bitolaMm, { n: atual.n + l.quantidadeTotal, m: atual.m + l.comprimentoTotalM, kg: atual.kg + l.pesoTotalKg });
    }
    expect([...doIfc.keys()].sort()).toEqual([...daTabela.keys()].sort());
    for (const [mm, t] of daTabela) {
      const i = doIfc.get(mm)!;
      expect(i.n, `Ø${mm}`).toBe(t.n);
      expect(Math.abs(i.m - t.m) / t.m, `Ø${mm} comprimento ${i.m} x ${t.m}`).toBeLessThan(0.001);
      expect(Math.abs(i.m * pesoAcoKgPorMetro(mm) - t.kg) / t.kg, `Ø${mm} peso`).toBeLessThan(0.001);
    }
  });

  it('a linha de centro é a da geração e fica dentro do concreto', () => {
    const concreto = vazia();
    const hospedeiros = [...ifc.e].filter(([, x]) => TIPOS_HOSPEDEIROS.includes(x.type));
    const caixas = new Map<number, Caixa>();
    for (const [id] of hospedeiros) {
      const c = ifc.caixaDoConcreto(id);
      if (!Number.isFinite(c.min[0])) continue;
      caixas.set(id, c);
      incluir(concreto, c.min);
      incluir(concreto, c.max);
    }
    const esperados: P3[][] = elementosEstruturaisComArmadura(projeto).flatMap((e) => barrasDoElemento(projeto, e.id).map((b) => b.pontos));
    // Índice pelo primeiro ponto (grade de 1 cm, com vizinhos) e conferência ponto a ponto com folga de 0,01 mm.
    const celula = (p: P3, d: P3 = [0, 0, 0]): string => p.map((v, k) => Math.round(v * 100) + d[k]!).join(',');
    const indice = new Map<string, P3[][]>();
    for (const pts of esperados) {
      const lista = indice.get(celula(pts[0]!)) ?? [];
      lista.push(pts);
      indice.set(celula(pts[0]!), lista);
    }
    const viz = [-1, 0, 1];
    const gerada = (pts: P3[]): boolean =>
      viz.some((i) => viz.some((j) => viz.some((k) => (indice.get(celula(pts[0]!, [i, j, k])) ?? []).some(
        (o) => o.length === pts.length && o.every((q, n) => q.every((v, c) => Math.abs(v - pts[n]![c]!) < 1e-5)),
      ))));
    const fora: string[] = [];
    let conferidas = 0;
    for (const [, rel] of ifc.de('IFCRELAGGREGATES')) {
      const dono = refs(rel.args[4]!)[0]!;
      const barras = refs(rel.args[5]!).map((r) => ifc.e.get(r)!).filter((x) => x.type === 'IFCREINFORCINGBAR');
      for (const barra of barras) {
        const { pontos } = ifc.eixoDaBarra(barra);
        conferidas++;
        expect(gerada(pontos), `linha de centro de ${barra.args[2]}`).toBe(true);
        // Arranques saem do próprio elemento para o vizinho e as gaiolas do bloco descem nas estacas: valem no conjunto.
        const caixa = caixas.get(dono)!;
        const dentro = (c: Caixa): boolean => pontos.every((p) => [0, 1, 2].every((k) => p[k]! >= c.min[k]! - 0.002 && p[k]! <= c.max[k]! + 0.002));
        if (!dentro(caixa) && !dentro(concreto)) fora.push(`${barra.args[2]} em ${ifc.e.get(dono)!.type}`);
      }
    }
    expect(conferidas).toBe(ifc.de('IFCREINFORCINGBAR').length);
    expect(fora).toEqual([]);
  }, 120_000);

  it('sem a opção não sai aço, e o concreto é o mesmo', () => {
    const sem = new Arquivo(projectIfc(projeto, new Date('2026-01-01T00:00:00Z'), 'pt', { incluirArmadura: false }));
    expect(sem.de('IFCREINFORCINGBAR')).toEqual([]);
    expect(sem.de('IFCREINFORCINGBARTYPE')).toEqual([]);
    for (const tipo of TIPOS_HOSPEDEIROS) expect(sem.de(tipo)).toHaveLength(ifc.de(tipo).length);
  });

  it('reimportar não transforma as barras em objetos e a tabela de ferros volta igual', () => {
    const { project: volta, report } = importIfc(texto);
    expect(report.skipped.IFCREINFORCINGBAR).toBeUndefined();
    expect(report.generic.IFCREINFORCINGBAR).toBeUndefined();
    expect(tabelaFerrosDoProjeto(volta).resumo).toEqual(tabelaFerrosDoProjeto(projeto).resumo);
  }, 120_000);
});
