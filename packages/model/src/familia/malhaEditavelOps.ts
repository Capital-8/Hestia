import { chaveAresta, clonarMalha, mapaDeArestas, materialDaFace, numeroDeVertices, posicao, type MalhaControle, type Vec3 } from './malhaEditavel.ts';
import { acrescentarFace, add, comp, dot, empurrarFis, facesDoVertice, fechar, fis, mul, sub, unit, ehMotivo as ehTexto, type ResultadoOp, type V3 } from './malhaEditavelApoio.ts';

export { ehMotivo, type ResultadoOp } from './malhaEditavelApoio.ts';

/*
 * Operações de modelagem da malha editável além de extrudar/mover (etapa C, parte 2): inserir laço de aresta, inset, apagar face,
 * mesclar e dissolver vértices. Chanfro em `malhaEditavelChanfro.ts` e simetria em `malhaEditavelSimetria.ts`. Mesmo contrato do
 * núcleo: puras, não renumeram vértices (só acrescentam), mantêm `materiais` alinhado às faces e devolvem o MOTIVO quando não dá.
 */

/** Apaga as faces (deixa o buraco). Não apaga todas. */
export function apagarFaces(m: MalhaControle, faces: readonly number[]): ResultadoOp {
  const fora = new Set(faces.filter((f) => f >= 0 && f < m.faces.length));
  if (fora.size === 0) return 'selecione uma ou mais faces para apagar';
  if (fora.size >= m.faces.length) return 'não dá para apagar todas as faces';
  const novo = clonarMalha(m);
  const manter = m.faces.map((_, i) => i).filter((i) => !fora.has(i));
  novo.faces = manter.map((i) => m.faces[i]!.slice());
  if (m.materiais !== undefined) novo.materiais = manter.map((i) => materialDaFace(m, i));
  return fechar(novo);
}

/** Recua cada face escolhida para dentro por `distanciaMm` e cria o anel de faces em volta. As faces escolhidas ficam como as internas. */
export function insetFaces(m: MalhaControle, faces: readonly number[], distanciaMm: number, esc: Vec3): ResultadoOp {
  const escolhidas = [...new Set(faces)].filter((f) => f >= 0 && f < m.faces.length).sort((a, b) => a - b);
  if (escolhidas.length === 0) return 'selecione uma ou mais faces para o inset';
  if (!(distanciaMm > 0)) return 'a distância do inset precisa ser maior que zero';
  const novo = clonarMalha(m);
  for (const fi of escolhidas) {
    const face = m.faces[fi]!;
    const pts = face.map((v) => fis(m, v, esc));
    const c = mul(pts.reduce((s, p) => add(s, p), [0, 0, 0] as V3), 1 / pts.length);
    let apotema = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      const e = unit(sub(b, a));
      const ac = sub(c, a);
      apotema += comp(sub(ac, mul(e, dot(ac, e))));
    }
    apotema /= pts.length;
    if (!(apotema > 1e-9)) continue;
    const k = Math.min(0.9, distanciaMm / apotema);
    const internos = pts.map((p) => empurrarFis(novo, add(p, mul(sub(c, p), k)), esc));
    const material = materialDaFace(m, fi);
    novo.faces[fi] = internos;
    for (let i = 0; i < face.length; i++) {
      const j = (i + 1) % face.length;
      acrescentarFace(novo, [face[i]!, face[j]!, internos[j]!, internos[i]!], material);
    }
  }
  return fechar(novo, escolhidas);
}

/** Junta os vértices no centro deles (o menor índice sobrevive). Faces que colapsam somem. */
export function mesclarVertices(m: MalhaControle, vertices: readonly number[]): ResultadoOp {
  const vs = [...new Set(vertices)].filter((v) => v >= 0 && v < numeroDeVertices(m)).sort((a, b) => a - b);
  if (vs.length < 2) return 'selecione dois ou mais vértices para mesclar';
  const alvo = vs[0]!;
  const mapa = new Map<number, number>(vs.map((v) => [v, alvo]));
  const novo = clonarMalha(m);
  let cx = 0;
  let cy = 0;
  let cz = 0;
  for (const v of vs) {
    const p = posicao(m, v);
    cx += p[0];
    cy += p[1];
    cz += p[2];
  }
  novo.vertices[alvo * 3] = cx / vs.length;
  novo.vertices[alvo * 3 + 1] = cy / vs.length;
  novo.vertices[alvo * 3 + 2] = cz / vs.length;
  const faces: number[][] = [];
  const materiais: string[] = [];
  m.faces.forEach((f, fi) => {
    const mapeada = f.map((v) => mapa.get(v) ?? v);
    const limpa = mapeada.filter((v, i) => v !== mapeada[(i + 1) % mapeada.length]);
    if (limpa.length < 3 || new Set(limpa).size !== limpa.length) return;
    faces.push(limpa);
    materiais.push(materialDaFace(m, fi));
  });
  if (faces.length === 0) return 'a mesclagem apagaria a malha inteira';
  novo.faces = faces;
  if (m.materiais !== undefined) novo.materiais = materiais;
  if (m.vincos !== undefined) {
    const vincos: Record<string, number> = {};
    for (const [k, valor] of Object.entries(m.vincos)) {
      const [a, b] = k.split('-').map(Number) as [number, number];
      const na = mapa.get(a) ?? a;
      const nb = mapa.get(b) ?? b;
      if (na === nb) continue;
      const chave = chaveAresta(na, nb);
      vincos[chave] = Math.max(vincos[chave] ?? 0, valor);
    }
    if (Object.keys(vincos).length > 0) novo.vincos = vincos;
    else delete novo.vincos;
  }
  return fechar(novo);
}

/** Dissolve o vértice: as faces em volta viram UMA face (o vértice some das faces). Só vértice interno e fechado ao redor. */
function dissolverUm(m: MalhaControle, v: number): ResultadoOp {
  const arestas = mapaDeArestas(m);
  const ao = facesDoVertice(m, v);
  if (ao.length < 2) return `o vértice ${v} está na borda ou isolado`;
  const primeira = ao[0]!;
  const poligono: number[] = [];
  const usadas: number[] = [];
  let atual = primeira;
  for (let passo = 0; passo <= ao.length; passo++) {
    usadas.push(atual);
    const f = m.faces[atual]!;
    const i = f.indexOf(v);
    const n = f.length;
    for (let k = 1; k < n; k++) poligono.push(f[(i + k) % n]!);
    const anterior = f[(i + n - 1) % n]!;
    const info = arestas.get(chaveAresta(anterior, v));
    if (info === undefined || info.faces.length !== 2) return `o vértice ${v} está na borda ou em aresta compartilhada por mais de duas faces`;
    const outra = info.faces.find((x) => x !== atual)!;
    if (outra === primeira) break;
    if (usadas.includes(outra)) return `o vértice ${v} não é uma junção simples`;
    atual = outra;
  }
  if (usadas.length !== ao.length) return `o vértice ${v} não é uma junção simples`;
  const limpo = poligono.filter((x, i) => x !== poligono[(i + 1) % poligono.length]);
  const final = limpo.filter((x, i) => !(i === limpo.length - 1 && x === limpo[0]));
  if (final.length < 3) return `o vértice ${v} deixaria a face degenerada`;
  const novo = clonarMalha(m);
  const fora = new Set(usadas);
  const faces: number[][] = [];
  const materiais: string[] = [];
  let posNova = -1;
  m.faces.forEach((f, i) => {
    if (fora.has(i)) {
      if (posNova < 0) {
        posNova = faces.length;
        faces.push(final);
        materiais.push(materialDaFace(m, primeira));
      }
      return;
    }
    faces.push(f.slice());
    materiais.push(materialDaFace(m, i));
  });
  novo.faces = faces;
  if (m.materiais !== undefined) novo.materiais = materiais;
  return fechar(novo);
}

export function dissolverVertices(m: MalhaControle, vertices: readonly number[]): ResultadoOp {
  const vs = [...new Set(vertices)].sort((a, b) => a - b);
  if (vs.length === 0) return 'selecione vértices para dissolver';
  let atual = m;
  for (const v of vs) {
    const r = dissolverUm(atual, v);
    if (ehTexto(r)) return r;
    atual = r.malha;
  }
  return { malha: atual };
}

/**
 * Insere um laço de aresta: atravessa os quadriláteros a partir da aresta `chave` e corta cada um ao meio (ou em `posicao`,
 * 0..1 medido a partir do vértice de menor índice da aresta escolhida). Faces que não são quadriláteros param o laço e recebem o
 * vértice novo na aresta. Devolve as arestas do laço novo em `faces` vazio (a seleção volta ao app).
 */
export function inserirLaco(m: MalhaControle, chave: string, posicaoNaAresta = 0.5): ResultadoOp {
  const arestas = mapaDeArestas(m);
  const inicio = arestas.get(chave);
  if (inicio === undefined) return 'aresta inexistente';
  const t0 = Math.max(0.05, Math.min(0.95, posicaoNaAresta));
  // origem de cada aresta do laço: o vértice de onde `t` é medido (mantém o corte paralelo).
  const origem = new Map<string, number>([[chave, inicio.a]]);
  const cortadas: Array<{ face: number; entrada: string; saida: string }> = [];
  const visitadas = new Set<number>();
  const percorrer = (primeira: string, de: number): void => {
    let aresta = primeira;
    let origemAtual = de;
    for (let guarda = 0; guarda < m.faces.length + 2; guarda++) {
      const info = arestas.get(aresta);
      if (info === undefined) return;
      const prox = info.faces.find((f) => !visitadas.has(f) && m.faces[f]!.length === 4);
      if (prox === undefined) return;
      const f = m.faces[prox]!;
      const [x, y] = [info.a, info.b];
      const i = f.findIndex((v, k) => (v === x && f[(k + 1) % 4] === y) || (v === y && f[(k + 1) % 4] === x));
      if (i < 0) return;
      // quad [p0,p1,p2,p3] com a entrada (p0,p1): a oposta é (p2,p3); p3 corresponde a p0, p2 a p1
      const p0 = f[i]!;
      const p2 = f[(i + 2) % 4]!;
      const p3 = f[(i + 3) % 4]!;
      const opostaOrigem = origemAtual === p0 ? p3 : p2;
      const oposta = chaveAresta(p2, p3);
      visitadas.add(prox);
      cortadas.push({ face: prox, entrada: aresta, saida: oposta });
      if (origem.has(oposta)) return;
      origem.set(oposta, opostaOrigem);
      aresta = oposta;
      origemAtual = opostaOrigem;
    }
  };
  origem.set(chave, inicio.a);
  percorrer(chave, inicio.a);
  // sentido contrário a partir da mesma aresta (a outra face dela)
  visitadas.clear();
  const primeirasFaces = cortadas.map((c) => c.face);
  for (const f of primeirasFaces) visitadas.add(f);
  percorrer(chave, inicio.a);
  if (cortadas.length === 0) return 'o laço precisa de ao menos um quadrilátero ao lado da aresta';

  const novo = clonarMalha(m);
  const meio = new Map<string, number>();
  for (const [k, de] of origem) {
    const info = arestas.get(k)!;
    const outro = info.a === de ? info.b : info.a;
    const pa = posicao(m, de);
    const pb = posicao(m, outro);
    novo.vertices.push(pa[0] + (pb[0] - pa[0]) * t0, pa[1] + (pb[1] - pa[1]) * t0, pa[2] + (pb[2] - pa[2]) * t0);
    meio.set(k, novo.vertices.length / 3 - 1);
  }
  const substituir = new Map<number, number[][]>();
  for (const c of cortadas) {
    const f = m.faces[c.face]!;
    const ie = f.findIndex((v, k) => chaveAresta(v, f[(k + 1) % 4]!) === c.entrada);
    const p0 = f[ie]!;
    const p1 = f[(ie + 1) % 4]!;
    const p2 = f[(ie + 2) % 4]!;
    const p3 = f[(ie + 3) % 4]!;
    const me = meio.get(c.entrada)!;
    const ms = meio.get(c.saida)!;
    substituir.set(c.face, [
      [p0, me, ms, p3],
      [me, p1, p2, ms],
    ]);
  }
  const faces: number[][] = [];
  const materiais: string[] = [];
  m.faces.forEach((f, i) => {
    const partes = substituir.get(i);
    if (partes !== undefined) {
      for (const p of partes) {
        faces.push(p);
        materiais.push(materialDaFace(m, i));
      }
      return;
    }
    // face fora do laço que tem aresta cortada: recebe o vértice novo
    const nova: number[] = [];
    for (let k = 0; k < f.length; k++) {
      const a = f[k]!;
      const b = f[(k + 1) % f.length]!;
      nova.push(a);
      const mid = meio.get(chaveAresta(a, b));
      if (mid !== undefined) nova.push(mid);
    }
    faces.push(nova);
    materiais.push(materialDaFace(m, i));
  });
  novo.faces = faces;
  if (m.materiais !== undefined) novo.materiais = materiais;
  if (m.vincos !== undefined) {
    const vincos = { ...m.vincos };
    for (const [k, valor] of Object.entries(m.vincos)) {
      const mid = meio.get(k);
      if (mid === undefined) continue;
      const info = arestas.get(k)!;
      delete vincos[k];
      vincos[chaveAresta(info.a, mid)] = valor;
      vincos[chaveAresta(mid, info.b)] = valor;
    }
    novo.vincos = vincos;
  }
  return fechar(novo);
}

