import { chaveAresta, clonarMalha, mapaDeArestas, materialDaFace, type MalhaControle, type Vec3 } from './malhaEditavel.ts';
import { add, comp, cross, dot, empurrarFis, facesDoVertice, fechar, fis, mul, sub, unit, type ResultadoOp, type V3 } from './malhaEditavelApoio.ts';

/* Chanfro (bevel) da malha editável. */

/** Largura máxima aceita: 45 % da menor aresta em volta dos vértices tocados. */
function larguraMaxima(m: MalhaControle, tocados: ReadonlySet<number>, esc: Vec3): number {
  let menor = Infinity;
  for (const info of mapaDeArestas(m).values()) {
    if (!tocados.has(info.a) && !tocados.has(info.b)) continue;
    menor = Math.min(menor, comp(sub(fis(m, info.a, esc), fis(m, info.b, esc))));
  }
  return menor * 0.45;
}

/**
 * Chanfro (bevel) das arestas escolhidas: cada aresta vira uma faixa de `larguraMm` (medida dentro de cada face vizinha) com
 * `segmentos` partes (1 = chanfro reto; mais = canto arredondado). Vértices com várias arestas chanfradas ganham a tampa.
 * Exige malha fechada em volta das arestas.
 */
export function chanfrarArestas(m: MalhaControle, chaves: readonly string[], larguraMm: number, segmentos: number, esc: Vec3): ResultadoOp {
  const arestas = mapaDeArestas(m);
  const bev = new Set(chaves.filter((k) => arestas.has(k)));
  if (bev.size === 0) return 'selecione uma ou mais arestas para chanfrar';
  if (!(larguraMm > 0)) return 'a largura do chanfro precisa ser maior que zero';
  const seg = Math.max(1, Math.min(8, Math.round(segmentos)));
  const tocados = new Set<number>();
  for (const k of bev) {
    const info = arestas.get(k)!;
    tocados.add(info.a);
    tocados.add(info.b);
  }
  for (const info of arestas.values()) {
    if ((tocados.has(info.a) || tocados.has(info.b)) && info.faces.length !== 2) return 'o chanfro precisa de malha fechada em volta das arestas';
  }
  const w = Math.min(larguraMm, larguraMaxima(m, tocados, esc));
  if (!(w > 1e-6)) return 'arestas curtas demais para chanfrar';

  const novo = clonarMalha(m);
  const pontoNaAresta = new Map<string, number>();
  const P = (v: number, u: number): number => {
    const k = `${v}>${u}`;
    const ja = pontoNaAresta.get(k);
    if (ja !== undefined) return ja;
    const a = fis(m, v, esc);
    const d = unit(sub(fis(m, u, esc), a));
    const id = empurrarFis(novo, add(a, mul(d, w)), esc);
    pontoNaAresta.set(k, id);
    return id;
  };
  const facesDaAresta = (a: number, b: number): number[] => arestas.get(chaveAresta(a, b))?.faces ?? [];
  /** Existe ponto P(v,u) na aresta (v,u) não chanfrada? Sim se alguma das duas faces tem a outra aresta do canto v chanfrada. */
  const precisaP = (v: number, u: number): boolean => {
    for (const fi of facesDaAresta(v, u)) {
      const f = m.faces[fi]!;
      const i = f.indexOf(v);
      const pv = f[(i + f.length - 1) % f.length]!;
      const nv = f[(i + 1) % f.length]!;
      const outro = pv === u ? nv : pv;
      if (bev.has(chaveAresta(v, outro))) return true;
    }
    return false;
  };

  const lista: number[][][] = m.faces.map(() => []);
  m.faces.forEach((f, fi) => {
    const n = f.length;
    const normal = unit(cross(sub(fis(m, f[1]!, esc), fis(m, f[0]!, esc)), sub(fis(m, f[n - 1]!, esc), fis(m, f[0]!, esc))));
    for (let i = 0; i < n; i++) {
      const v = f[i]!;
      const pv = f[(i + n - 1) % n]!;
      const nv = f[(i + 1) % n]!;
      const bp = bev.has(chaveAresta(pv, v));
      const bn = bev.has(chaveAresta(v, nv));
      if (bp && bn) {
        const p = fis(m, v, esc);
        const e1 = unit(sub(fis(m, pv, esc), p));
        const e2 = unit(sub(fis(m, nv, esc), p));
        const n1 = unit(sub(e2, mul(e1, dot(e2, e1))));
        const n2 = unit(sub(e1, mul(e2, dot(e1, e2))));
        const d1 = dot(e2, n1);
        const d2 = dot(e1, n2);
        let q: V3;
        if (Math.abs(d1) < 1e-6 || Math.abs(d2) < 1e-6) q = add(p, mul(unit(cross(normal, e1)), w));
        else q = add(p, add(mul(e1, w / d2), mul(e2, w / d1)));
        lista[fi]!.push([empurrarFis(novo, q, esc)]);
      } else if (bn) lista[fi]!.push([P(v, pv)]);
      else if (bp) lista[fi]!.push([P(v, nv)]);
      else {
        const l: number[] = [];
        const p1 = precisaP(v, pv);
        const p2 = precisaP(v, nv);
        if (p1) l.push(P(v, pv));
        if (!(p1 && p2)) l.push(v);
        if (p2) l.push(P(v, nv));
        lista[fi]!.push(l);
      }
    }
  });

  const novasFaces: number[][] = m.faces.map((_, fi) => lista[fi]!.flat());
  const materiais: string[] = m.faces.map((_, i) => materialDaFace(m, i));
  const faixas: Array<{ face: number[]; mat: string }> = [];
  const arcos = new Map<string, number[]>();
  const cantoDe = (fi: number, v: number): number => lista[fi]![m.faces[fi]!.indexOf(v)]![0]!;

  for (const k of bev) {
    const { a, b, faces: fs } = arestas.get(k)!;
    const [f1, f2] = fs as [number, number];
    // F é a face que percorre a→b; G percorre b→a
    const percorreAB = (fi: number): boolean => {
      const f = m.faces[fi]!;
      const i = f.indexOf(a);
      return f[(i + 1) % f.length] === b;
    };
    const F = percorreAB(f1) ? f1 : f2;
    const G = F === f1 ? f2 : f1;
    const AF = cantoDe(F, a);
    const BF = cantoDe(F, b);
    const AG = cantoDe(G, a);
    const BG = cantoDe(G, b);
    const arco = (de: number, x: number, y: number): number[] => {
      const pts: number[] = [x];
      const c = fis(m, de, esc);
      const px = fis(novo, x, [1, 1, 1]);
      const py = fis(novo, y, [1, 1, 1]);
      const X: V3 = [px[0] * esc[0], px[1] * esc[1], px[2] * esc[2]];
      const Y: V3 = [py[0] * esc[0], py[1] * esc[1], py[2] * esc[2]];
      for (let r = 1; r < seg; r++) {
        const t = r / seg;
        const q = add(add(mul(X, (1 - t) * (1 - t)), mul(c, 2 * t * (1 - t))), mul(Y, t * t));
        pts.push(empurrarFis(novo, q, esc));
      }
      pts.push(y);
      return pts;
    };
    const arcoA = arco(a, AF, AG);
    const arcoB = arco(b, BF, BG);
    arcos.set(`${AF}|${AG}`, arcoA);
    arcos.set(`${AG}|${AF}`, arcoA.slice().reverse());
    arcos.set(`${BF}|${BG}`, arcoB);
    arcos.set(`${BG}|${BF}`, arcoB.slice().reverse());
    for (let r = 0; r < seg; r++) faixas.push({ face: [arcoB[r]!, arcoA[r]!, arcoA[r + 1]!, arcoB[r + 1]!], mat: materialDaFace(m, F) });
  }

  // Tampas nos vértices com arestas chanfradas.
  const tampas: Array<{ face: number[]; mat: string }> = [];
  for (const v of tocados) {
    const ao = facesDoVertice(m, v);
    if (ao.length < 3) continue;
    const ordem: number[] = [];
    let atual = ao[0]!;
    for (let g = 0; g <= ao.length; g++) {
      ordem.push(atual);
      const f = m.faces[atual]!;
      const i = f.indexOf(v);
      const nv = f[(i + 1) % f.length]!;
      const outra = facesDaAresta(v, nv).find((x) => x !== atual);
      if (outra === undefined || outra === ao[0]) break;
      atual = outra;
    }
    if (ordem.length !== ao.length) continue;
    let anel: number[] = [];
    for (const fi of ordem) anel.push(...lista[fi]![m.faces[fi]!.indexOf(v)]!);
    anel = anel.filter((x, i) => x !== anel[(i + 1) % anel.length]);
    if (anel.length < 3) continue;
    const cheio: number[] = [];
    for (let i = 0; i < anel.length; i++) {
      const x = anel[i]!;
      const y = anel[(i + 1) % anel.length]!;
      cheio.push(x);
      const a = arcos.get(`${x}|${y}`);
      if (a !== undefined) cheio.push(...a.slice(1, -1));
    }
    // orientação: a normal da tampa deve concordar com a soma das normais das faces ao redor
    let alvo: V3 = [0, 0, 0];
    for (const fi of ordem) {
      const f = m.faces[fi]!;
      const pts = f.map((q) => fis(m, q, esc));
      let nx = 0;
      let ny = 0;
      let nz = 0;
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i]!;
        const q = pts[(i + 1) % pts.length]!;
        nx += (p[1] - q[1]) * (p[2] + q[2]);
        ny += (p[2] - q[2]) * (p[0] + q[0]);
        nz += (p[0] - q[0]) * (p[1] + q[1]);
      }
      alvo = add(alvo, [nx, ny, nz]);
    }
    const pts = cheio.map((q) => fis(novo, q, esc));
    let nx = 0;
    let ny = 0;
    let nz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const q = pts[(i + 1) % pts.length]!;
      nx += (p[1] - q[1]) * (p[2] + q[2]);
      ny += (p[2] - q[2]) * (p[0] + q[0]);
      nz += (p[0] - q[0]) * (p[1] + q[1]);
    }
    tampas.push({ face: dot([nx, ny, nz], alvo) >= 0 ? cheio : cheio.slice().reverse(), mat: materialDaFace(m, ordem[0]!) });
  }

  // Costura de arcos nas faces comuns (T-junction): onde dois vértices seguidos têm arco, insere os intermediários.
  const costurada = novasFaces.map((f) => {
    const out: number[] = [];
    for (let i = 0; i < f.length; i++) {
      const x = f[i]!;
      const y = f[(i + 1) % f.length]!;
      out.push(x);
      const a = arcos.get(`${x}|${y}`);
      if (a !== undefined) out.push(...a.slice(1, -1));
    }
    return out;
  });
  novo.faces = [...costurada, ...faixas.map((x) => x.face), ...tampas.map((x) => x.face)];
  const todosMat = [...materiais, ...faixas.map((x) => x.mat), ...tampas.map((x) => x.mat)];
  if (m.materiais !== undefined || todosMat.some((x) => x !== '')) novo.materiais = todosMat;
  return fechar(novo);
}

