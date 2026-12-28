/**
 * Conferência numérica do móvel: peça solta, peça atravessando outra, apoio pequeno para o tamanho, medida total
 * diferente da pedida, triângulos demais e material inexistente. Cada aviso diz como corrigir.
 */

import { definicaoMaterialUnico, type Familia, type Material } from '@hestia/model';
import { medidaDoMovel } from './encaixe.ts';
import type { Vec } from './formas.ts';
import { solidosDe, uniao, type Solido } from './geometria.ts';
import { areaDe, dentro, dentroXYZ, distancia, malhaMm, pertoXYZ } from './malha.ts';
import {
  atravessa,
  criarChaveVertice,
  foraCaixaXYZ,
  pertoSupXYZ,
  pontoNaCaixaXYZ,
  triIntersectaCaixa,
  type ParteConferir as Parte,
} from './conferirAtravessa.ts';

export type TipoAviso = 'solta' | 'atravessa' | 'apoio' | 'medida' | 'triangulos' | 'material' | 'erro';
export interface Aviso {
  tipo: TipoAviso;
  partes: string[];
  mensagem: string;
}

export interface OpcoesConferir {
  toleranciaMm?: number;
  /** Pares de ids que se cruzam de propósito (solda, encaixe). */
  intencionais?: readonly (readonly string[])[];
  maxTriangulos?: number;
  materiaisProjeto?: Readonly<Record<string, Material>>;
  /** Devolve também cada par ligado, com a penetração (mm) ou, se não entra, a folga. */
  medirLigacoes?: boolean;
}

export interface Ligacao {
  a: string;
  b: string;
  penetracaoMm: number;
  folgaMm: number;
}

const macio = (s: Solido): boolean => s.material !== null && definicaoMaterialUnico(s.material)?.categoria === 'fabric';

const tocamCaixas = (p: Solido, q: Solido, folga: number): boolean =>
  p.min[0] <= q.max[0] + folga && q.min[0] <= p.max[0] + folga &&
  p.min[1] <= q.max[1] + folga && q.min[1] <= p.max[1] + folga &&
  p.min[2] <= q.max[2] + folga && q.min[2] <= p.max[2] + folga;

/** Conta quantos triângulos de `a` intersectam a caixa de `b` expandida por `folga`. */
function contarCruzamentos(a: Parte, b: Parte, folga: number): number {
  const am = a.m;
  const bs = b.s;
  let total = 0;
  for (let n = 0; n < am.tris.length; n++) {
    if (triIntersectaCaixa(am, n, bs, folga)) total += 1;
  }
  return total;
}

/** Pontos da superfície de `a` que encostam ou entram em `b` (zero alocação escalar, parada exata quando cobertura já ok). */
function contato(a: Parte, b: Parte, tol: number, completo = false, pararNoPrimeiro = false): Vec[] {
  const pontos: Vec[] = [];
  const bs = b.s;
  const h = Math.max(6, Math.max(
    Math.min(a.s.max[0], bs.max[0]) - Math.max(a.s.min[0], bs.min[0]),
    Math.min(a.s.max[1], bs.max[1]) - Math.max(a.s.min[1], bs.min[1]),
    Math.min(a.s.max[2], bs.max[2]) - Math.max(a.s.min[2], bs.min[2]),
  ) / 60);
  const hSq = h * h;
  const bm = b.m;
  const am = a.m;
  const coords = am.coords;
  const chave = criarChaveVertice(bs);
  const testados = new Set<number | string>();
  let cMinX = Infinity, cMaxX = -Infinity;
  let cMinY = Infinity, cMaxY = -Infinity;
  let cMinZ = Infinity, cMaxZ = -Infinity;
  let pronto = false;
  const pushPt = (x: number, y: number, z: number): void => {
    pontos.push([x, y, z]);
    if (x < cMinX) cMinX = x; if (x > cMaxX) cMaxX = x;
    if (y < cMinY) cMinY = y; if (y > cMaxY) cMaxY = y;
    if (z < cMinZ) cMinZ = z; if (z > cMaxZ) cMaxZ = z;
    if (pararNoPrimeiro) pronto = true;
  };
  const testarPt = (x: number, y: number, z: number): void => {
    if (pronto || !pontoNaCaixaXYZ(x, y, z, bs, tol)) return;
    if (!completo && pontos.length > 0 && x >= cMinX && x <= cMaxX && y >= cMinY && y <= cMaxY && z >= cMinZ && z <= cMaxZ) return;
    const k = chave(x, y, z);
    if (testados.has(k)) return;
    testados.add(k);
    if (pertoXYZ(bm, x, y, z, tol) || dentroXYZ(bm, x, y, z)) pushPt(x, y, z);
  };
  const visitar = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void => {
    if (pronto || foraCaixaXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bs, tol)) return;
    if (!completo) {
      if (pontos.length > 0 &&
        Math.min(ax, bx, cx) >= cMinX && Math.max(ax, bx, cx) <= cMaxX &&
        Math.min(ay, by, cy) >= cMinY && Math.max(ay, by, cy) <= cMaxY &&
        Math.min(az, bz, cz) >= cMinZ && Math.max(az, bz, cz) <= cMaxZ) {
        return;
      }
      if (!pertoSupXYZ(ax, ay, az, bx, by, bz, cx, cy, cz, bm, tol)) {
        if (dentroXYZ(bm, (ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3)) {
          pushPt((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
          if (!pronto) { pushPt(ax, ay, az); pushPt(bx, by, bz); pushPt(cx, cy, cz); }
        }
        return;
      }
    }
    const d0 = (bx - ax) ** 2 + (by - ay) ** 2 + (bz - az) ** 2;
    const d1 = (cx - bx) ** 2 + (cy - by) ** 2 + (cz - bz) ** 2;
    const d2 = (ax - cx) ** 2 + (ay - cy) ** 2 + (az - cz) ** 2;
    const l0 = d0 > hSq, l1 = d1 > hSq, l2 = d2 > hSq;
    const quantos = (l0 ? 1 : 0) + (l1 ? 1 : 0) + (l2 ? 1 : 0);
    if (quantos === 0) {
      testarPt((ax + bx + cx) / 3, (ay + by + cy) / 3, (az + bz + cz) / 3);
      testarPt(ax, ay, az); testarPt(bx, by, bz); testarPt(cx, cy, cz);
      return;
    }
    if (quantos === 3) {
      const abx = (ax + bx) * 0.5, aby = (ay + by) * 0.5, abz = (az + bz) * 0.5;
      const bcx = (bx + cx) * 0.5, bcy = (by + cy) * 0.5, bcz = (bz + cz) * 0.5;
      const cax = (cx + ax) * 0.5, cay = (cy + ay) * 0.5, caz = (cz + az) * 0.5;
      visitar(ax, ay, az, abx, aby, abz, cax, cay, caz);
      visitar(abx, aby, abz, bx, by, bz, bcx, bcy, bcz);
      visitar(cax, cay, caz, bcx, bcy, bcz, cx, cy, cz);
      visitar(abx, aby, abz, bcx, bcy, bcz, cax, cay, caz);
      return;
    }
    const i = quantos === 1 ? (l0 ? 0 : l1 ? 1 : 2) : ((!l0 ? 0 : !l1 ? 1 : 2) + 1) % 3;
    const vax = i === 0 ? ax : i === 1 ? bx : cx, vay = i === 0 ? ay : i === 1 ? by : cy, vaz = i === 0 ? az : i === 1 ? bz : cz;
    const vbx = i === 0 ? bx : i === 1 ? cx : ax, vby = i === 0 ? by : i === 1 ? cy : ay, vbz = i === 0 ? bz : i === 1 ? cz : az;
    const vcx = i === 0 ? cx : i === 1 ? ax : bx, vcy = i === 0 ? cy : i === 1 ? ay : by, vcz = i === 0 ? cz : i === 1 ? az : bz;
    const abx = (vax + vbx) * 0.5, aby = (vay + vby) * 0.5, abz = (vaz + vbz) * 0.5;
    if (quantos === 1) {
      visitar(vax, vay, vaz, abx, aby, abz, vcx, vcy, vcz);
      visitar(abx, aby, abz, vbx, vby, vbz, vcx, vcy, vcz);
      return;
    }
    const bcx = (vbx + vcx) * 0.5, bcy = (vby + vcy) * 0.5, bcz = (vbz + vcz) * 0.5;
    visitar(abx, aby, abz, vbx, vby, vbz, bcx, bcy, bcz);
    visitar(vax, vay, vaz, abx, aby, abz, bcx, bcy, bcz);
    visitar(vax, vay, vaz, bcx, bcy, bcz, vcx, vcy, vcz);
  };
  for (let n = 0; n < am.tris.length && !pronto; n++) {
    if (!triIntersectaCaixa(am, n, bs, tol)) continue;
    const o = n * 9;
    visitar(coords[o]!, coords[o + 1]!, coords[o + 2]!, coords[o + 3]!, coords[o + 4]!, coords[o + 5]!, coords[o + 6]!, coords[o + 7]!, coords[o + 8]!);
  }
  return pontos;
}

/** Quanto um entra no outro (maior profundidade dos pontos de dentro); sem entrar, a menor folga. */
function medir(a: Parte, b: Parte, pontosA: Vec[], pontosB: Vec[]): Ligacao {
  let penetracao = 0;
  let folga = 64;
  for (const [pontos, outro] of [[pontosA, b], [pontosB, a]] as const) {
    const passo = Math.max(1, Math.floor(pontos.length / 600));
    for (let k = 0; k < pontos.length; k += passo) {
      const d = distancia(outro.m, pontos[k]!);
      if (dentro(outro.m, pontos[k]!)) penetracao = Math.max(penetracao, d);
      else folga = Math.min(folga, d);
    }
  }
  const um = (n: number): number => Math.round(n * 10) / 10;
  return { a: a.nome, b: b.nome, penetracaoMm: um(penetracao), folgaMm: penetracao > 0.05 ? 0 : um(folga) };
}

export function conferir(f: Familia, opcoes: OpcoesConferir = {}): { avisos: Aviso[]; triangulos: number; ligacoes?: Ligacao[] } {
  const ligacoes: Ligacao[] = [];
  const tol = opcoes.toleranciaMm ?? 1.5;
  const { solidos, triangulos, erros } = solidosDe(f);
  const avisos: Aviso[] = erros.map((e) => ({ tipo: 'erro', partes: [], mensagem: e }));
  const contagem = new Map<string, number>();
  const partes: Parte[] = solidos.map((s) => {
    const n = (contagem.get(s.id) ?? 0) + 1;
    contagem.set(s.id, n);
    const m = malhaMm(s);
    const area = m.tris.reduce((soma, t) => soma + areaDe(t), 0);
    return { s, m, area, nome: n === 1 ? s.id : `${s.id}#${n}`, caixaria: s.id.startsWith('cx_') };
  });

  const pai = partes.map((_, i) => i);
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i]!)));
  const np = partes.length;
  const apMinX = new Float64Array(np).fill(Infinity);
  const apMaxX = new Float64Array(np).fill(-Infinity);
  const apMinY = new Float64Array(np).fill(Infinity);
  const apMaxY = new Float64Array(np).fill(-Infinity);
  const apMinZ = new Float64Array(np).fill(Infinity);
  const apMaxZ = new Float64Array(np).fill(-Infinity);
  const apCount = new Int32Array(np);
  const lado0 = new Float64Array(np);
  const lado1 = new Float64Array(np);
  const lado2 = new Float64Array(np);
  const precisaApoio = new Uint8Array(np);
  for (let i = 0; i < np; i++) {
    const p = partes[i]!;
    const lx = p.s.max[0] - p.s.min[0];
    const ly = p.s.max[1] - p.s.min[1];
    const lz = p.s.max[2] - p.s.min[2];
    lado0[i] = lx; lado1[i] = ly; lado2[i] = lz;
    const meio = [lx, ly, lz].sort((x, y) => y - x)[1]!;
    if (!p.caixaria && meio >= 200) precisaApoio[i] = 1;
  }
  const coberturaDe = (i: number): number => {
    const fx = lado0[i]! > 0 ? Math.min(1, (apMaxX[i]! - apMinX[i]!) / lado0[i]!) : 0;
    const fy = lado1[i]! > 0 ? Math.min(1, (apMaxY[i]! - apMinY[i]!) / lado1[i]!) : 0;
    const fz = lado2[i]! > 0 ? Math.min(1, (apMaxZ[i]! - apMinZ[i]!) / lado2[i]!) : 0;
    const f0 = Math.max(fx, fy, fz);
    const f2 = Math.min(fx, fy, fz);
    const f1 = fx + fy + fz - f0 - f2;
    return f0 * f1;
  };
  const coberturaOk = (i: number): boolean => !precisaApoio[i] || (apCount[i]! > 0 && coberturaDe(i) >= 0.15);
  const registrarApoio = (i: number, pts: readonly Vec[]): void => {
    if (pts.length === 0) return;
    let mnx = apMinX[i]!, mxx = apMaxX[i]!, mny = apMinY[i]!, mxy = apMaxY[i]!, mnz = apMinZ[i]!, mxz = apMaxZ[i]!;
    for (let k = 0; k < pts.length; k++) {
      const q = pts[k]!;
      if (q[0] < mnx) mnx = q[0]; if (q[0] > mxx) mxx = q[0];
      if (q[1] < mny) mny = q[1]; if (q[1] > mxy) mxy = q[1];
      if (q[2] < mnz) mnz = q[2]; if (q[2] > mxz) mxz = q[2];
    }
    apMinX[i] = mnx; apMaxX[i] = mxx;
    apMinY[i] = mny; apMaxY[i] = mxy;
    apMinZ[i] = mnz; apMaxZ[i] = mxz;
    apCount[i] = apCount[i]! + pts.length;
  };

  const livres = new Set((opcoes.intencionais ?? []).map((p) => [...p].sort().join('|')));
  for (let i = 0; i < np; i++) {
    for (let j = i + 1; j < np; j++) {
      const [a, b] = [partes[i]!, partes[j]!];
      if (!tocamCaixas(a.s, b.s, tol)) continue;
      if (a.caixaria && b.caixaria && !opcoes.medirLigacoes) {
        pai[raiz(j)] = raiz(i);
        continue;
      }
      let pontosA: Vec[];
      let pontosB: Vec[];
      if (opcoes.medirLigacoes) {
        pontosA = contato(a, b, tol, true);
        pontosB = contato(b, a, tol, true);
      } else {
        const pararCedo = coberturaOk(i) && coberturaOk(j);
        const na = contarCruzamentos(a, b, tol);
        const nb = contarCruzamentos(b, a, tol);
        if (na <= nb) {
          pontosA = contato(a, b, tol, false, pararCedo);
          pontosB = pontosA.length === 0 ? contato(b, a, tol, false, pararCedo) : [];
        } else {
          pontosB = contato(b, a, tol, false, pararCedo);
          pontosA = pontosB.length === 0 ? contato(a, b, tol, false, pararCedo) : [];
        }
      }
      const pontos = pontosA.length > 0 ? pontosA : pontosB;
      if (pontos.length === 0) continue;
      pai[raiz(j)] = raiz(i);
      if (opcoes.medirLigacoes) ligacoes.push(medir(a, b, pontosA, pontosB));
      registrarApoio(i, pontos);
      registrarApoio(j, pontos);
      // Tecido contra tecido cede: almofadas e assentos se apertam sem que isso seja erro de montagem.
      if (a.caixaria || b.caixaria || (macio(a.s) && macio(b.s)) || livres.has([a.s.id, b.s.id].sort().join('|'))) continue;
      for (const [x, y] of [[a, b], [b, a]] as const) {
        if (!atravessa(x, y)) continue;
        avisos.push({ tipo: 'atravessa', partes: [x.nome, y.nome], mensagem: `"${x.nome}" atravessa "${y.nome}". Encurte ou mova uma delas para terminar na face da outra; se o cruzamento é proposital (solda, encaixe), repita com "intencionais": [["${x.s.id}","${y.s.id}"]].` });
        break;
      }
    }
  }

  // Peça solta: fora do maior conjunto ligado.
  const volume = (p: Parte): number => [0, 1, 2].reduce((v, d) => v * Math.max(1, p.s.max[d]! - p.s.min[d]!), 1);
  const grupos = new Map<number, number>();
  partes.forEach((p, i) => grupos.set(raiz(i), (grupos.get(raiz(i)) ?? 0) + volume(p)));
  const principal = [...grupos.entries()].sort((x, y) => y[1] - x[1])[0]?.[0];
  const soltas = partes.filter((p, i) => !p.caixaria && raiz(i) !== principal).map((p) => p.nome);
  if (soltas.length > 0) {
    avisos.push({ tipo: 'solta', partes: soltas, mensagem: `peça solta (não encosta no restante): ${soltas.slice(0, 12).join(', ')}. Use "encaixe" ou criador.superficie para encostar, ou acrescente a fixação.` });
  }

  // Apoio pequeno: peça grande em duas direções cujos contatos cobrem só um canto ou uma faixa dela.
  for (let i = 0; i < np; i++) {
    if (!precisaApoio[i] || apCount[i] === 0) continue;
    const cobertura = coberturaDe(i);
    if (cobertura < 0.15) {
      const nome = partes[i]!.nome;
      avisos.push({ tipo: 'apoio', partes: [nome], mensagem: `"${nome}" se apoia em uma área pequena para o tamanho (${Math.round(cobertura * 100)}% da peça). Espalhe fixações afastadas que encostem nela (use criador.superficie para achar a altura).` });
    }
  }

  // Portas, frentes de gaveta e puxadores sobrepostos ficam à frente da medida da caixa: não contam na medida pedida.
  const caixa = uniao(solidos.filter((s) => !/^cx_(porta|pux|gav_frente)_/.test(s.id)));
  if (caixa) {
    (['largura', 'profundidade', 'altura'] as const).forEach((nome, d) => {
      const pedido = medidaDoMovel(f, (['L', 'P', 'A'] as const)[d]!);
      const real = caixa.max[d]! - caixa.min[d]!;
      if (pedido > 0 && Math.abs(real - pedido) > Math.max(10, pedido * 0.015)) {
        avisos.push({ tipo: 'medida', partes: [], mensagem: `${nome} do conjunto é ${Math.round(real)} mm, mas o móvel pede ${Math.round(pedido)} mm. Ajuste as peças ou use criador.medidas.` });
      }
    });
  }
  const limite = opcoes.maxTriangulos ?? 200000;
  if (triangulos > limite) avisos.push({ tipo: 'triangulos', partes: [], mensagem: `${triangulos} triângulos (limite ${limite}): reduza "segmentos", "passos" ou "subdivisao".` });
  const chapas = new Set(f.parametros.filter((x) => x.tipo === 'chapa' || x.tipo === 'material').flatMap((x) => [String(x.padrao), ...(x.opcoes ?? []).map((o) => String(o.valor))]));
  for (const p of partes) {
    const id = p.s.material;
    if (id !== null && !chapas.has(id) && !f.parametros.some((x) => x.id === id) && !opcoes.materiaisProjeto?.[id] && !definicaoMaterialUnico(id)) {
      avisos.push({ tipo: 'material', partes: [p.nome], mensagem: `material inexistente "${id}" em "${p.nome}": consulte material.listar e troque com criador.material.` });
    }
  }
  return { avisos, triangulos, ...(opcoes.medirLigacoes ? { ligacoes } : {}) };
}
