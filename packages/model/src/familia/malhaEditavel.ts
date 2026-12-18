/*
 * Malha EDITÁVEL de polígonos (etapa C do modelador de móveis). Só dados e funções puras, sem DOM nem three.
 *
 * Os vértices ficam NORMALIZADOS (x, y, z divididos por largura, profundidade e altura do corpo): trocar L/P/A por fórmula
 * estica a peça inteira, como na malha importada. As operações que dependem de medida real (extrudar, normais) recebem a
 * escala `esc` em milímetros. Faces são listas de índices de vértice em sentido anti-horário visto de fora; índices NUNCA
 * são renumerados por uma operação (extrudar só acrescenta), por isso seleção e vincos sobrevivem ao desfazer.
 * Vincos: sharpness inteiro por aresta (chave "a-b" com a < b); `VINCO_VIVO` = aresta viva em qualquer nível de subdivisão.
 */

export type Vec3 = [number, number, number];

export interface MalhaControle {
  /** x,y,z de cada vértice, normalizados pelas medidas do corpo. */
  vertices: number[];
  faces: number[][];
  vincos?: Record<string, number>;
  /** Material de cada face (mesmo tamanho de `faces`; '' = o material do corpo). Ausente = todas com o do corpo. */
  materiais?: string[];
}

export type ModoSelecaoMalha = 'vertice' | 'aresta' | 'face';

/** Elementos selecionados: índice do vértice, "a-b" da aresta ou índice da face, sempre como texto. */
export interface SelecaoMalha {
  modo: ModoSelecaoMalha;
  ids: string[];
}

export const NIVEL_MAX_SUBDIVISAO = 3;
export const VINCO_VIVO = 99;
/** Teto de faces da malha de controle e de faces depois de subdividir (cada face vira 2 triângulos). */
export const LIMITE_FACES_CONTROLE = 4096;
export const LIMITE_FACES_FINAL = 100_000;

export function chaveAresta(a: number, b: number): string { return a < b ? `${a}-${b}` : `${b}-${a}`; }
export function lerChave(chave: string): [number, number] | null { const m = /^(\d+)-(\d+)$/.exec(chave); return m === null ? null : [Number(m[1]), Number(m[2])]; }

export function clonarMalha(m: MalhaControle): MalhaControle {
  return {
    vertices: m.vertices.slice(),
    faces: m.faces.map((f) => f.slice()),
    ...(m.vincos !== undefined ? { vincos: { ...m.vincos } } : {}),
    ...(m.materiais !== undefined ? { materiais: m.materiais.slice() } : {}),
  };
}

/** Material da face `i` ('' = o do corpo). */
export function materialDaFace(m: MalhaControle, i: number): string { return m.materiais?.[i] ?? ''; }

/** Lista de materiais alinhada às faces (cria com '' se ainda não existia). */
export function materiaisAlinhados(m: MalhaControle): string[] {
  return m.faces.map((_, i) => m.materiais?.[i] ?? '');
}

/** Pôe `material` ('' ou null = o do corpo) nas faces indicadas. */
export function definirMaterialFaces(m: MalhaControle, faces: readonly number[], material: string | null): MalhaControle {
  const novo = clonarMalha(m);
  const lista = materiaisAlinhados(m);
  for (const f of faces) if (f >= 0 && f < lista.length) lista[f] = material ?? '';
  if (lista.some((x) => x !== '')) novo.materiais = lista;
  else delete novo.materiais;
  return novo;
}

/** Cubo unitário [0..1]³ com 6 faces (quadriláteros) voltadas para fora. */
export function caixaControle(): MalhaControle {
  return {
    vertices: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1],
    faces: [
      [0, 3, 2, 1],
      [4, 5, 6, 7],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [2, 3, 7, 6],
      [3, 0, 4, 7],
    ],
  };
}

export function numeroDeVertices(m: MalhaControle): number { return Math.floor(m.vertices.length / 3); }
export function posicao(m: MalhaControle, i: number): Vec3 { return [m.vertices[i * 3] ?? 0, m.vertices[i * 3 + 1] ?? 0, m.vertices[i * 3 + 2] ?? 0]; }

/** Normal NÃO normalizada (vetor de Newell, módulo = 2 × área) da face, com os vértices na escala `esc`. */
export function normalDaFace(m: MalhaControle, face: readonly number[], esc: Vec3 = [1, 1, 1]): Vec3 {
  let nx = 0;
  let ny = 0;
  let nz = 0;
  for (let i = 0; i < face.length; i++) {
    const [ax, ay, az] = posicao(m, face[i]!);
    const [bx, by, bz] = posicao(m, face[(i + 1) % face.length]!);
    const px = ax * esc[0];
    const py = ay * esc[1];
    const pz = az * esc[2];
    const qx = bx * esc[0];
    const qy = by * esc[1];
    const qz = bz * esc[2];
    nx += (py - qy) * (pz + qz);
    ny += (pz - qz) * (px + qx);
    nz += (px - qx) * (py + qy);
  }
  return [nx, ny, nz];
}

function unitario(v: Vec3): Vec3 {
  const n = Math.hypot(v[0], v[1], v[2]);
  return n > 1e-12 ? [v[0] / n, v[1] / n, v[2] / n] : [0, 0, 1];
}

/** Normal unitária (para fora) da face na escala `esc`. */
export function normalUnitariaDaFace(m: MalhaControle, indiceFace: number, esc: Vec3 = [1, 1, 1]): Vec3 {
  const f = m.faces[indiceFace]; return f === undefined ? [0, 0, 1] : unitario(normalDaFace(m, f, esc));
}

/** Vértices (sem repetir, em ordem crescente) tocados pela seleção. */
export function verticesDaSelecao(m: MalhaControle, sel: SelecaoMalha): number[] {
  const out = new Set<number>();
  for (const id of sel.ids) {
    if (sel.modo === 'vertice') {
      const v = Number(id);
      if (Number.isInteger(v) && v >= 0 && v < numeroDeVertices(m)) out.add(v);
    } else if (sel.modo === 'aresta') {
      const par = lerChave(id);
      if (par !== null) for (const v of par) if (v < numeroDeVertices(m)) out.add(v);
    } else {
      for (const v of m.faces[Number(id)] ?? []) out.add(v);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Centro (média dos vértices) da seleção, normalizado; vazio = origem. */
export function centroDaSelecao(m: MalhaControle, sel: SelecaoMalha): Vec3 {
  const vs = verticesDaSelecao(m, sel);
  if (vs.length === 0) return [0, 0, 0];
  let x = 0;
  let y = 0;
  let z = 0;
  for (const v of vs) {
    const p = posicao(m, v);
    x += p[0];
    y += p[1];
    z += p[2];
  }
  return [x / vs.length, y / vs.length, z / vs.length];
}

/** Soma `delta` (normalizado) aos vértices indicados. */
export function moverVertices(m: MalhaControle, vertices: readonly number[], delta: Vec3): MalhaControle {
  const novo = clonarMalha(m);
  for (const v of new Set(vertices)) {
    if (v < 0 || v >= numeroDeVertices(novo)) continue;
    novo.vertices[v * 3] = (novo.vertices[v * 3] ?? 0) + delta[0];
    novo.vertices[v * 3 + 1] = (novo.vertices[v * 3 + 1] ?? 0) + delta[1];
    novo.vertices[v * 3 + 2] = (novo.vertices[v * 3 + 2] ?? 0) + delta[2];
  }
  return novo;
}

export function moverSelecao(m: MalhaControle, sel: SelecaoMalha, delta: Vec3): MalhaControle {
  return moverVertices(m, verticesDaSelecao(m, sel), delta);
}

/** Leva o centro da seleção para `alvo` (normalizado): é o que a digitação de X/Y/Z faz. */
export function centrarSelecao(m: MalhaControle, sel: SelecaoMalha, alvo: Vec3): MalhaControle {
  const c = centroDaSelecao(m, sel);
  return moverSelecao(m, sel, [alvo[0] - c[0], alvo[1] - c[1], alvo[2] - c[2]]);
}

export interface ResultadoExtrusao {
  malha: MalhaControle;
  /** As mesmas faces, agora a tampa da extrusão: seguem selecionadas. */
  faces: number[];
}

/**
 * Extrude as faces `faces` por `distanciaMm` ao longo da normal (negativa afunda). Os vértices da seleção são duplicados, as
 * faces escolhidas passam a usar os novos e o contorno da seleção ganha faces laterais. Índices antigos não mudam.
 * Regiões de várias faces seguem a média das normais dos vértices. Devolve `null` se não houver face válida.
 */
export function extrudarFaces(m: MalhaControle, faces: readonly number[], distanciaMm: number, esc: Vec3): ResultadoExtrusao | null {
  const escolhidas = [...new Set(faces)].filter((f) => f >= 0 && f < m.faces.length).sort((a, b) => a - b);
  if (escolhidas.length === 0 || !Number.isFinite(distanciaMm)) return null;
  const novo = clonarMalha(m);
  const nV = numeroDeVertices(novo);
  const novoDe = new Map<number, number>();
  const normalDe = new Map<number, Vec3>();
  const arestasDirigidas = new Map<string, Array<[number, number, number]>>();
  for (const fi of escolhidas) {
    const face = m.faces[fi]!;
    const n = normalDaFace(m, face, esc);
    for (let i = 0; i < face.length; i++) {
      const a = face[i]!;
      const b = face[(i + 1) % face.length]!;
      if (!novoDe.has(a)) novoDe.set(a, nV + novoDe.size);
      const acc = normalDe.get(a) ?? [0, 0, 0];
      normalDe.set(a, [acc[0] + n[0], acc[1] + n[1], acc[2] + n[2]]);
      const chave = chaveAresta(a, b);
      const lista = arestasDirigidas.get(chave) ?? [];
      lista.push([a, b, fi]);
      arestasDirigidas.set(chave, lista);
    }
  }
  for (const [antigo] of novoDe) {
    const p = posicao(m, antigo);
    const d = unitario(normalDe.get(antigo)!);
    novo.vertices.push(
      p[0] + (esc[0] > 0 ? (d[0] * distanciaMm) / esc[0] : 0),
      p[1] + (esc[1] > 0 ? (d[1] * distanciaMm) / esc[1] : 0),
      p[2] + (esc[2] > 0 ? (d[2] * distanciaMm) / esc[2] : 0),
    );
  }
  for (const fi of escolhidas) novo.faces[fi] = m.faces[fi]!.map((v) => novoDe.get(v)!);
  const laterais: number[][] = [];
  const materiaisLaterais: string[] = [];
  for (const lista of arestasDirigidas.values()) {
    if (lista.length !== 1) continue; // aresta interna da região: sem parede
    const [a, b, origem] = lista[0]!;
    laterais.push([a, b, novoDe.get(b)!, novoDe.get(a)!]);
    materiaisLaterais.push(materialDaFace(m, origem));
  }
  // Com distância negativa a mesma ordem já deixa a parede voltada para dentro do poço (fora do sólido).
  novo.faces.push(...laterais);
  if (novo.materiais !== undefined) novo.materiais.push(...materiaisLaterais);
  return { malha: novo, faces: escolhidas };
}

/** Define (`valor` > 0) ou remove (0) o vinco das arestas "a-b" escolhidas; só vale para arestas que existem. */
export function definirVinco(m: MalhaControle, arestas: readonly string[], valor: number): MalhaControle {
  const novo = clonarMalha(m);
  const existentes = new Set(mapaDeArestas(m).keys());
  const vincos = { ...(novo.vincos ?? {}) };
  for (const chave of arestas) {
    if (!existentes.has(chave)) continue;
    if (valor > 0) vincos[chave] = Math.min(VINCO_VIVO, Math.round(valor));
    else delete vincos[chave];
  }
  if (Object.keys(vincos).length > 0) novo.vincos = vincos;
  else delete novo.vincos;
  return novo;
}

interface ArestaInfo {
  a: number;
  b: number;
  faces: number[];
}

export function mapaDeArestas(m: MalhaControle): Map<string, ArestaInfo> {
  const mapa = new Map<string, ArestaInfo>();
  m.faces.forEach((face, fi) => {
    for (let i = 0; i < face.length; i++) {
      const a = face[i]!;
      const b = face[(i + 1) % face.length]!;
      const chave = chaveAresta(a, b);
      const info = mapa.get(chave);
      if (info === undefined) mapa.set(chave, { a: Math.min(a, b), b: Math.max(a, b), faces: [fi] });
      else info.faces.push(fi);
    }
  });
  return mapa;
}

/** Faces totais depois de `niveis` subdivisões (a primeira transforma cada n-gono em n quadriláteros; as outras ×4). */
export function facesDepoisDeSubdividir(m: MalhaControle, niveis: number): number {
  if (niveis <= 0) return m.faces.length;
  const primeiro = m.faces.reduce((s, f) => s + f.length, 0);
  return primeiro * 4 ** (niveis - 1);
}

/** Motivo de recusa da malha, ou `null` se estiver íntegra (índices, números finitos, limites). */
export function problemaDaMalha(m: MalhaControle, niveis = 0): string | null {
  if (!Array.isArray(m.vertices) || m.vertices.length < 9 || m.vertices.length % 3 !== 0 || m.vertices.some((v) => typeof v !== 'number' || !Number.isFinite(v))) {
    return 'a malha precisa de pelo menos 3 vértices com números finitos';
  }
  if (!Array.isArray(m.faces) || m.faces.length === 0) return 'a malha precisa de pelo menos uma face';
  if (m.faces.length > LIMITE_FACES_CONTROLE) return `a malha passa de ${LIMITE_FACES_CONTROLE} faces`;
  const n = numeroDeVertices(m);
  for (const f of m.faces) {
    if (!Array.isArray(f) || f.length < 3 || f.some((v) => !Number.isInteger(v) || v < 0 || v >= n)) return 'face com índice de vértice inválido';
    if (new Set(f).size !== f.length) return 'face com vértice repetido';
  }
  if (m.vincos !== undefined) {
    for (const [k, v] of Object.entries(m.vincos)) {
      const par = lerChave(k);
      if (par === null || par[0] >= par[1] || par[1] >= n || !Number.isFinite(v) || v < 0) return `vinco inválido (${k})`;
    }
  }
  if (m.materiais !== undefined && (m.materiais.length !== m.faces.length || m.materiais.some((x) => typeof x !== 'string'))) return 'materiais por face fora de sincronia com as faces';
  if (!Number.isInteger(niveis) || niveis < 0 || niveis > NIVEL_MAX_SUBDIVISAO) return `a subdivisão vai de 0 a ${NIVEL_MAX_SUBDIVISAO}`;
  if (facesDepoisDeSubdividir(m, niveis) > LIMITE_FACES_FINAL) return 'a subdivisão passa do limite de faces; use um nível menor';
  return null;
}

type P3 = [number, number, number];

function somar(a: P3, b: P3, k = 1): P3 {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}

function escalar(a: P3, k: number): P3 {
  return [a[0] * k, a[1] * k, a[2] * k];
}

/** Um nível de Catmull-Clark com vincos inteiros (regra de crista; arestas de borda contam como vincos). */
function umNivel(m: MalhaControle): MalhaControle {
  const nV = numeroDeVertices(m);
  const nF = m.faces.length;
  const arestas = mapaDeArestas(m);
  const chaves = [...arestas.keys()];
  const indiceAresta = new Map<string, number>();
  chaves.forEach((c, i) => indiceAresta.set(c, nV + nF + i));
  const P = (i: number): P3 => posicao(m, i);

  const ponto = m.faces.map((f) => {
    let s: P3 = [0, 0, 0];
    for (const v of f) s = somar(s, P(v));
    return escalar(s, 1 / f.length);
  });
  const vivaDe = (chave: string, info: ArestaInfo): boolean => info.faces.length !== 2 || (m.vincos?.[chave] ?? 0) > 0;
  const pontoAresta = new Map<string, P3>();
  for (const [chave, info] of arestas) {
    const meio = escalar(somar(P(info.a), P(info.b)), 0.5);
    if (vivaDe(chave, info)) pontoAresta.set(chave, meio);
    else pontoAresta.set(chave, escalar(somar(somar(P(info.a), P(info.b)), somar(ponto[info.faces[0]!]!, ponto[info.faces[1]!]!)), 0.25));
  }

  const arestasDoVertice: string[][] = Array.from({ length: nV }, () => []);
  const facesDoVertice: number[][] = Array.from({ length: nV }, () => []);
  for (const [chave, info] of arestas) {
    arestasDoVertice[info.a]!.push(chave);
    arestasDoVertice[info.b]!.push(chave);
  }
  m.faces.forEach((f, fi) => {
    for (const v of f) facesDoVertice[v]!.push(fi);
  });

  const vertices: number[] = [];
  const empurrar = (p: P3): void => {
    vertices.push(p[0], p[1], p[2]);
  };
  for (let v = 0; v < nV; v++) {
    const p = P(v);
    const incidentes = arestasDoVertice[v]!;
    const vivas = incidentes.filter((c) => vivaDe(c, arestas.get(c)!));
    if (incidentes.length < 3 && vivas.length < 2) {
      empurrar(p);
    } else if (vivas.length >= 3) {
      empurrar(p);
    } else if (vivas.length === 2) {
      const outro = (c: string): P3 => {
        const info = arestas.get(c)!;
        return P(info.a === v ? info.b : info.a);
      };
      empurrar(escalar(somar(somar(escalar(p, 6), outro(vivas[0]!)), outro(vivas[1]!)), 1 / 8));
    } else {
      const n = incidentes.length;
      let q: P3 = [0, 0, 0];
      for (const f of facesDoVertice[v]!) q = somar(q, ponto[f]!);
      q = escalar(q, 1 / facesDoVertice[v]!.length);
      let r: P3 = [0, 0, 0];
      for (const c of incidentes) {
        const info = arestas.get(c)!;
        r = somar(r, escalar(somar(P(info.a), P(info.b)), 0.5));
      }
      r = escalar(r, 1 / n);
      empurrar(escalar(somar(somar(q, r, 2), p, n - 3), 1 / n));
    }
  }
  for (const p of ponto) empurrar(p);
  for (const chave of chaves) empurrar(pontoAresta.get(chave)!);

  const faces: number[][] = [];
  const materiais: string[] = [];
  m.faces.forEach((f, fi) => {
    for (let i = 0; i < f.length; i++) {
      materiais.push(materialDaFace(m, fi));
      const v = f[i]!;
      const prox = f[(i + 1) % f.length]!;
      const ant = f[(i + f.length - 1) % f.length]!;
      faces.push([v, indiceAresta.get(chaveAresta(v, prox))!, nV + fi, indiceAresta.get(chaveAresta(ant, v))!]);
    }
  });

  const resultado: MalhaControle = { vertices, faces };
  if (m.materiais !== undefined) resultado.materiais = materiais;
  if (m.vincos !== undefined) {
    const vincos: Record<string, number> = {};
    for (const [chave, valor] of Object.entries(m.vincos)) {
      const info = arestas.get(chave);
      if (info === undefined || valor <= 1) continue;
      const e = indiceAresta.get(chave)!;
      vincos[chaveAresta(info.a, e)] = valor - 1;
      vincos[chaveAresta(e, info.b)] = valor - 1;
    }
    if (Object.keys(vincos).length > 0) resultado.vincos = vincos;
  }
  return resultado;
}

/** Superfície de subdivisão (Catmull-Clark) com `niveis` passos (0 = a própria malha de controle). */
export function subdividir(m: MalhaControle, niveis: number): MalhaControle {
  let atual = m;
  for (let i = 0; i < niveis; i++) atual = umNivel(atual);
  return atual;
}

export interface TriangulosMalha {
  positions: number[];
  normals: number[];
  indices: number[];
  /** Face da malha (subdividida) de cada triângulo: liga o triângulo ao material da face. */
  faceDoTriangulo: number[];
}

/**
 * Triângulos para desenhar, na escala `esc` (m). Um vértice por canto de face: as normais se juntam só entre faces vizinhas
 * com ângulo menor que `anguloSuaveGraus`, então caixa sem subdivisão fica chapada e superfície subdividida fica lisa, mas
 * a aresta viva (vinco) continua nítida.
 */
export function triangulosDaMalha(m: MalhaControle, esc: Vec3, anguloSuaveGraus = 40): TriangulosMalha {
  const limiteCos = Math.cos((anguloSuaveGraus * Math.PI) / 180);
  const normais = m.faces.map((f) => normalDaFace(m, f, esc));
  const unit = normais.map(unitario);
  const facesDoVertice = new Map<number, number[]>();
  m.faces.forEach((f, fi) => {
    for (const v of f) {
      const l = facesDoVertice.get(v);
      if (l === undefined) facesDoVertice.set(v, [fi]);
      else l.push(fi);
    }
  });
  // Arestas vincadas separam as normais mesmo quando o ângulo entre as faces é pequeno: o vinco continua vivo.
  const paresVincados = new Set<string>();
  if (m.vincos !== undefined) {
    const arestas = mapaDeArestas(m);
    for (const [chave, valor] of Object.entries(m.vincos)) {
      const info = valor > 0 ? arestas.get(chave) : undefined;
      if (info === undefined) continue;
      for (let i = 0; i < info.faces.length; i++)
        for (let j = i + 1; j < info.faces.length; j++) {
          const a = info.faces[i]!;
          const b = info.faces[j]!;
          paresVincados.add(a < b ? `${a}-${b}` : `${b}-${a}`);
        }
    }
  }
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];
  const faceDoTriangulo: number[] = [];
  m.faces.forEach((f, fi) => {
    const base = positions.length / 3;
    for (const v of f) {
      const p = posicao(m, v);
      positions.push(p[0] * esc[0], p[1] * esc[1], p[2] * esc[2]);
      let n: Vec3 = [0, 0, 0];
      for (const g of facesDoVertice.get(v) ?? []) {
        const a = unit[fi]!;
        const b = unit[g]!;
        const par = fi < g ? `${fi}-${g}` : `${g}-${fi}`;
        if (g === fi || (!paresVincados.has(par) && a[0] * b[0] + a[1] * b[1] + a[2] * b[2] >= limiteCos)) {
          n = [n[0] + normais[g]![0], n[1] + normais[g]![1], n[2] + normais[g]![2]];
        }
      }
      const u = Math.hypot(n[0], n[1], n[2]) > 1e-12 ? unitario(n) : unit[fi]!;
      normals.push(u[0], u[1], u[2]);
    }
    for (let i = 1; i + 1 < f.length; i++) {
      indices.push(base, base + i, base + i + 1);
      faceDoTriangulo.push(fi);
    }
  });
  return { positions, normals, indices, faceDoTriangulo };
}

/** Malha de controle por triângulos soldados (posições iguais viram um vértice), normalizada por `ref` (medida de cada eixo). */
export function malhaDeTriangulos(posicoes: readonly number[], indices: readonly number[], ref: Vec3): MalhaControle | null {
  const quant = 1e-7;
  const idDe = new Map<string, number>();
  const vertices: number[] = [];
  const mapa: number[] = [];
  for (let i = 0; i + 2 < posicoes.length; i += 3) {
    const x = posicoes[i]!;
    const y = posicoes[i + 1]!;
    const z = posicoes[i + 2]!;
    const chave = `${Math.round(x / quant)}|${Math.round(y / quant)}|${Math.round(z / quant)}`;
    let id = idDe.get(chave);
    if (id === undefined) {
      id = vertices.length / 3;
      idDe.set(chave, id);
      vertices.push(ref[0] > 0 ? x / ref[0] : 0, ref[1] > 0 ? y / ref[1] : 0, ref[2] > 0 ? z / ref[2] : 0);
    }
    mapa.push(id);
  }
  const faces: number[][] = [];
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const t = [mapa[indices[i]!], mapa[indices[i + 1]!], mapa[indices[i + 2]!]];
    if (t.some((v) => v === undefined) || new Set(t).size !== 3) continue;
    faces.push(t as number[]);
  }
  return faces.length === 0 ? null : { vertices, faces };
}
