/*
 * Caminho dos condutores do quadro (ficha quadro-medidas-rotas): o interior visto de frente vira uma grade em ângulo
 * reto e cada fio procura o menor caminho entre as duas pontas contornando módulos e barras. Quem disputa o mesmo lugar
 * paga caro e é refeito; no fim os trechos paralelos são repartidos na largura livre de cada corredor (mais finos
 * quando não cabem). Cruzar é permitido e custa pouco. Este arquivo tem só o cálculo plano (x, z em mm), puro e
 * determinístico.
 */

export interface RetanguloGrade {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Sentido em que o condutor deixa o terminal. */
export type SentidoPino = 'cima' | 'baixo' | 'esquerda' | 'direita';

export interface PontaGrade {
  /** Identidade do terminal: dois fios no mesmo terminal recebem pinos vizinhos. */
  terminal: string;
  x: number;
  z: number;
  sentido: SentidoPino;
  /** Quanto o pino pode se afastar do centro do terminal. */
  meiaJanela: number;
}

export interface FioGrade {
  id: string;
  a: PontaGrade;
  b: PontaGrade;
  diametro: number;
  ordem?: number;
  /** Fios do mesmo tronco (pente) saem juntos do terminal `a` e dividem o caminho: é o mesmo condutor físico. */
  tronco?: string;
  /** Corredor lateral fixado pela pessoa. */
  lado?: 'esquerda' | 'direita';
}

export interface OpcoesGrade {
  /** Limites internos úteis. */
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** Módulos já com a margem de afastamento: nenhum condutor passa por dentro. */
  modulos: readonly RetanguloGrade[];
  /** Barras: dá para cruzar pela frente, não para correr por cima. */
  barras: readonly RetanguloGrade[];
  fios: readonly FioGrade[];
  folga: number;
}

export interface ResultadoGrade {
  /** Caminho plano de cada fio, do terminal `a` ao terminal `b`. */
  caminhos: Map<string, Array<[number, number]>>;
  /** Diâmetro desenhado: o real, reduzido quando as vizinhas ficam mais juntas que ele. */
  diametros: Map<string, number>;
  /** Espessura de cada trecho do caminho; `diametros` é a menor delas. */
  espessuras: Map<string, number[]>;
}

/**
 * Posições ordenadas o mais perto possível das desejadas, com pelo menos `vaos[i]` entre os vizinhos `i` e `i + 1`
 * (regressão isotônica: blocos vizinhos que se atropelam viram um só, centrado na média).
 */
export function espalhar(desejados: readonly number[], vaos: readonly number[]): number[] {
  const desloc: number[] = [0];
  for (let i = 1; i < desejados.length; i++) desloc.push(desloc[i - 1]! + vaos[i - 1]!);
  const blocos: Array<{ soma: number; n: number }> = [];
  desejados.forEach((d, i) => {
    let bloco = { soma: d - desloc[i]!, n: 1 };
    for (;;) {
      const ant = blocos[blocos.length - 1];
      if (!ant || ant.soma / ant.n <= bloco.soma / bloco.n + 1e-9) break;
      blocos.pop();
      bloco = { soma: ant.soma + bloco.soma, n: ant.n + bloco.n };
    }
    blocos.push(bloco);
  });
  const out: number[] = [];
  for (const b of blocos) for (let i = 0; i < b.n; i++) out.push(b.soma / b.n + desloc[out.length]!);
  return out;
}

/** Distância entre linhas da grade: passo de um fio comum mais a folga. */
const PASSO_GRADE_MM = 4.5;
/** Fio mais grosso que isto reserva só este espaço na grade e afina onde encostar em vizinho. */
const DIAMETRO_MAXIMO_NA_GRADE_MM = 3.5;
/** Trecho reto mínimo antes da primeira curva, para a ponta e o número aparecerem. */
const SAIDA_MINIMA_MM = 5;
/** Custo de cada curva, em mm de fio: evita escadinhas. */
const CUSTO_CURVA = 7;
const CUSTO_CRUZAMENTO = 1.2;
const PRESSA = 1.15;
const CUSTO_ATRAVESSAR = 20;
/** Num corredor lotado o vão entre paralelos encolhe no máximo até esta fração (os fios afinam junto). */
const APERTO_MINIMO = 0.15;
const VOLTAS_DE_DISPUTA = 1;
/** Peso inicial de dividir o mesmo lugar: baixo, porque a repartição no fim abre os paralelos; alto daria voltas. */
const PENA_INICIAL = 0.15;

const vertical = (s: SentidoPino): boolean => s === 'cima' || s === 'baixo';

interface Pino {
  x: number;
  z: number;
  sentido: SentidoPino;
  /** Primeiro ponto livre depois da saída reta do terminal. */
  sx: number;
  sz: number;
}

interface Plano {
  fio: FioGrade;
  rede: number;
  raio: number;
  a: Pino;
  b: Pino;
  /** Nós do caminho, da saída de `a` à saída de `b`. */
  nos: number[];
  /** Chaves (nó × 2 + eixo) marcadas na ocupação. */
  marcas: number[];
  /** Posição em `marcas` onde começa o caminho (antes dela, as saídas dos bornes). */
  doCaminho: number;
  /** Já se viu que não há passagem livre entre as duas pontas. */
  cercado?: boolean;
}

/** Posição de cada pino: no centro do terminal quando está só; repartida na largura dele quando há vizinhos. */
function pinosDosTerminais(fios: readonly FioGrade[]): Map<string, { a: [number, number]; b: [number, number] }> {
  interface Uso { fio: FioGrade; ponta: 'a' | 'b'; chave: string; outro: number }
  const usos = new Map<string, Uso[]>();
  for (const fio of fios) {
    for (const ponta of ['a', 'b'] as const) {
      const p = fio[ponta];
      const q = fio[ponta === 'a' ? 'b' : 'a'];
      const lista = usos.get(p.terminal) ?? [];
      lista.push({ fio, ponta, chave: ponta === 'a' && fio.tronco !== undefined ? `t:${fio.tronco}` : `${fio.id}:${ponta}`, outro: vertical(p.sentido) ? q.x : q.z });
      usos.set(p.terminal, lista);
    }
  }
  const out = new Map<string, { a: [number, number]; b: [number, number] }>();
  for (const lista of usos.values()) {
    const medias = new Map<string, { soma: number; n: number }>();
    for (const u of lista) {
      const m = medias.get(u.chave) ?? { soma: 0, n: 0 };
      m.soma += u.outro;
      m.n += 1;
      medias.set(u.chave, m);
    }
    const chaves = [...medias.keys()].sort((p, q) => medias.get(p)!.soma / medias.get(p)!.n - medias.get(q)!.soma / medias.get(q)!.n || p.localeCompare(q));
    for (const u of lista) {
      const p = u.fio[u.ponta];
      const passo = Math.min(PASSO_GRADE_MM, (2 * p.meiaJanela) / chaves.length);
      const d = (chaves.indexOf(u.chave) - (chaves.length - 1) / 2) * passo;
      const reg = out.get(u.fio.id) ?? { a: [0, 0] as [number, number], b: [0, 0] as [number, number] };
      reg[u.ponta] = vertical(p.sentido) ? [p.x + d, p.z] : [p.x, p.z + d];
      out.set(u.fio.id, reg);
    }
  }
  return out;
}

const OPOSTO: Record<SentidoPino, SentidoPino> = { cima: 'baixo', baixo: 'cima', esquerda: 'direita', direita: 'esquerda' };

/** Quando o lado de saída do terminal acaba dentro de um módulo e o oposto está livre, sai pelo oposto. */
function sentidoLivre(x: number, z: number, sentido: SentidoPino, o: OpcoesGrade): SentidoPino {
  const livre = (s: SentidoPino): boolean => {
    const [sx, sz] = saidaDoPino(x, z, s, o, 0);
    return !o.modulos.some((r) => sx > r.x0 + 0.01 && sx < r.x1 - 0.01 && sz > r.z0 + 0.01 && sz < r.z1 - 0.01);
  };
  return !livre(sentido) && livre(OPOSTO[sentido]) ? OPOSTO[sentido] : sentido;
}

/**
 * Sai do terminal em linha reta até ficar fora do que o envolve (o próprio módulo ou barra), sem entrar no que houver
 * adiante.
 */
function saidaDoPino(x: number, z: number, sentido: SentidoPino, o: OpcoesGrade, extra: number): [number, number] {
  const dx = sentido === 'direita' ? 1 : sentido === 'esquerda' ? -1 : 0;
  const dz = sentido === 'cima' ? 1 : sentido === 'baixo' ? -1 : 0;
  const todos = [...o.modulos.map((r) => ({ r, m: extra })), ...o.barras.map((r) => ({ r, m: 0.5 }))];
  const contem = ({ r, m }: { r: RetanguloGrade; m: number }, px: number, pz: number): boolean =>
    px > r.x0 - m && px < r.x1 + m && pz > r.z0 - m && pz < r.z1 + m;
  const proprios = todos.filter((q) => contem(q, x, z));
  let dentro = 0.5;
  for (const { r, m } of proprios) dentro = Math.max(dentro, (dx > 0 ? r.x1 + m - x : dx < 0 ? x - r.x0 + m : dz > 0 ? r.z1 + m - z : z - r.z0 + m) + 0.5);
  let d = Math.max(SAIDA_MINIMA_MM, dentro);
  for (const q of todos) {
    if (proprios.includes(q) || !contem(q, x + dx * d, z + dz * d)) continue;
    const { r, m } = q;
    // Nunca fica dentro do que o envolve, mesmo que o vizinho encoste.
    d = Math.max(dentro, (dx > 0 ? r.x0 - m - x : dx < 0 ? x - r.x1 - m : dz > 0 ? r.z0 - m - z : z - r.z1 - m) - 0.5);
  }
  const sx = Math.min(o.xMax, Math.max(o.xMin, x + dx * d));
  const sz = Math.min(o.zMax, Math.max(o.zMin, z + dz * d));
  return [dx !== 0 ? sx : x, dz !== 0 ? sz : z];
}

/** Linhas regulares da grade, com passo nunca menor que o nominal. */
function linhas(min: number, max: number): number[] {
  const n = Math.max(1, Math.floor((max - min) / PASSO_GRADE_MM));
  const passo = (max - min) / n;
  return Array.from({ length: n + 1 }, (_, i) => min + i * passo);
}

function indiceDe(lista: readonly number[], v: number): number {
  let a = 0;
  let b = lista.length - 1;
  while (a < b) {
    const m = (a + b) >> 1;
    if (lista[m]! < v) a = m + 1;
    else b = m;
  }
  return a > 0 && v - lista[a - 1]! < lista[a]! - v ? a - 1 : a;
}

/** Fila de prioridade mínima em vetores tipados (entradas repetidas são descartadas na saída). */
class Fila {
  private chaves = new Float64Array(4096);
  private itens = new Int32Array(4096);
  n = 0;

  por(chave: number, item: number): void {
    if (this.n === this.chaves.length) {
      const c = new Float64Array(this.n * 2);
      c.set(this.chaves);
      this.chaves = c;
      const i = new Int32Array(this.n * 2);
      i.set(this.itens);
      this.itens = i;
    }
    let p = this.n++;
    while (p > 0) {
      const pai = (p - 1) >> 1;
      if (this.chaves[pai]! <= chave) break;
      this.chaves[p] = this.chaves[pai]!;
      this.itens[p] = this.itens[pai]!;
      p = pai;
    }
    this.chaves[p] = chave;
    this.itens[p] = item;
  }

  tirar(): number {
    const topo = this.itens[0]!;
    const chave = this.chaves[--this.n]!;
    const item = this.itens[this.n]!;
    let p = 0;
    for (;;) {
      let f = 2 * p + 1;
      if (f >= this.n) break;
      if (f + 1 < this.n && this.chaves[f + 1]! < this.chaves[f]!) f++;
      if (this.chaves[f]! >= chave) break;
      this.chaves[p] = this.chaves[f]!;
      this.itens[p] = this.itens[f]!;
      p = f;
    }
    this.chaves[p] = chave;
    this.itens[p] = item;
    return topo;
  }
}

/**
 * Último acerto das espessuras pela geometria final: onde dois trechos paralelos ficaram mais juntos que a espessura
 * deles, os dois afinam até sobrar vão entre eles.
 */
function afinarVizinhos(caminhos: ReadonlyMap<string, Array<[number, number]>>, espessuras: Map<string, number[]>, redes: ReadonlyMap<string, number>, folga: number): void {
  const porEixo: Array<Array<{ id: string; i: number; fixo: number; de: number; ate: number }>> = [[], []];
  let alcance = 0;
  for (const [id, pts] of caminhos) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [ax, az] = pts[i]!;
      const [bx, bz] = pts[i + 1]!;
      const emPe = Math.abs(ax - bx) < 1e-6;
      porEixo[emPe ? 0 : 1]!.push({ id, i, fixo: emPe ? ax : az, de: emPe ? Math.min(az, bz) : Math.min(ax, bx), ate: emPe ? Math.max(az, bz) : Math.max(ax, bx) });
      alcance = Math.max(alcance, espessuras.get(id)![i]!);
    }
  }
  alcance += Math.min(folga, (alcance * 2) / 3);
  for (const lista of porEixo) {
    lista.sort((p, q) => p.fixo - q.fixo);
    for (let i = 0; i < lista.length; i++) {
      const a = lista[i]!;
      for (let j = i + 1; j < lista.length && lista[j]!.fixo - a.fixo < alcance; j++) {
        const b = lista[j]!;
        const vao = b.fixo - a.fixo;
        if (redes.get(a.id) === redes.get(b.id) || vao <= 1e-4 || Math.min(a.ate, b.ate) - Math.max(a.de, b.de) <= 0.5) continue;
        const da = espessuras.get(a.id)!;
        const db = espessuras.get(b.id)!;
        const soma = da[a.i]! + db[b.i]!;
        // Vão pedido entre os eixos: metade da soma mais a folga (ou um terço da soma, o que for menor).
        const cabe = soma / 2 + Math.min(folga, soma / 3) <= vao + 1e-9 ? soma : (soma / 3 <= folga ? (vao * 6) / 5 : Math.max((vao * 6) / 5, 2 * (vao - folga)));
        if (cabe >= soma) continue;
        // Aperta primeiro o mais grosso: um toco encostado não reduz um condutor de entrada a fio de cabelo.
        const [fino, grosso] = da[a.i]! <= db[b.i]! ? [[da, a.i], [db, b.i]] as const : [[db, b.i], [da, a.i]] as const;
        const menor = Math.min(fino[0][fino[1]]!, cabe / 2);
        fino[0][fino[1]] = menor;
        grosso[0][grosso[1]] = Math.min(grosso[0][grosso[1]]!, cabe - menor);
      }
    }
  }
}

type Ponto = [number, number];

/** Tira pontos repetidos e os do meio de três alinhados (inclusive vaivém). */
function limpar(pontos: readonly Ponto[]): Ponto[] {
  const out: Ponto[] = [];
  const igual = (a: number, b: number): boolean => Math.abs(a - b) <= 1e-6;
  for (const [x, z] of pontos) {
    for (;;) {
      const u = out[out.length - 1];
      if (u && igual(u[0], x) && igual(u[1], z)) break;
      const v = out[out.length - 2];
      if (u && v && ((igual(v[0], u[0]) && igual(u[0], x)) || (igual(v[1], u[1]) && igual(u[1], z)))) {
        out.pop();
        continue;
      }
      out.push([x, z]);
      break;
    }
  }
  return out;
}

/** Caminho em pontos, do pino ao pino: a grade encosta nas coordenadas exatas das saídas. */
function emPontos(p: Plano, meio: Ponto[], modulos: readonly RetanguloGrade[]): Ponto[] {
  const va = vertical(p.a.sentido);
  const vb = vertical(p.b.sentido);
  const sa: Ponto = va ? [p.a.x, p.a.sz] : [p.a.sx, p.a.z];
  const sb: Ponto = vb ? [p.b.x, p.b.sz] : [p.b.sx, p.b.z];
  const grade = meio.map(([x, z]) => [x, z] as Ponto);
  const preso = [new Uint8Array(meio.length), new Uint8Array(meio.length)];
  // Um pedaço da grade só se muda para a linha exata do borne se, lá, não passar a entrar em módulo.
  const toca = (q: Ponto, r: Ponto): boolean => modulos.some((m) =>
    Math.max(q[0], r[0]) > m.x0 + 0.5 && Math.min(q[0], r[0]) < m.x1 - 0.5 && Math.max(q[1], r[1]) > m.z0 + 0.5 && Math.min(q[1], r[1]) < m.z1 - 0.5);
  const mudar = (indices: readonly number[], c: 0 | 1, valor: number): void => {
    const antes = indices.map((j) => meio[j]![c]);
    for (const j of indices) meio[j]![c] = valor;
    const entrou = indices.some((j) => (j > 0 && toca(meio[j - 1]!, meio[j]!) && !toca(grade[j - 1]!, grade[j]!)) || (j + 1 < meio.length && toca(meio[j]!, meio[j + 1]!) && !toca(grade[j]!, grade[j + 1]!)));
    if (entrou) indices.forEach((j, k) => { meio[j]![c] = antes[k]!; });
    else for (const j of indices) preso[c]![j] = 1;
  };
  for (const c of [0, 1] as const) {
    const fim = meio.length - 1;
    const doComeco: number[] = [];
    for (let j = 0; j <= fim && grade[j]![c] === grade[0]![c]; j++) doComeco.push(j);
    mudar(doComeco, c, sa[c]);
    const doFim: number[] = [];
    for (let j = fim; j >= 0 && grade[j]![c] === grade[fim]![c] && !preso[c]![j]; j--) doFim.push(j);
    mudar(doFim, c, sb[c]);
  }
  const cru: Ponto[] = [[p.a.x, p.a.z], sa, ...meio, sb, [p.b.x, p.b.z]];
  const out: Ponto[] = [cru[0]!];
  for (let i = 1; i < cru.length; i++) {
    const q = out[out.length - 1]!;
    const r = cru[i]!;
    if (Math.abs(q[0] - r[0]) > 1e-6 && Math.abs(q[1] - r[1]) > 1e-6) {
      // As duas saídas caíram na mesma linha da grade: um degrau no meio do trecho.
      if (va && vb) out.push([q[0], (q[1] + r[1]) / 2], [r[0], (q[1] + r[1]) / 2]);
      else if (!va && !vb) out.push([(q[0] + r[0]) / 2, q[1]], [(q[0] + r[0]) / 2, r[1]]);
      else out.push([q[0], r[1]]);
    }
    out.push(r);
  }
  const limpo = limpar(out);
  return limpo.length >= 2 ? limpo : [[p.a.x, p.a.z], [p.b.x, p.b.z]];
}

interface Faixa {
  pos: number;
  de: number;
  ate: number;
  lo: number;
  hi: number;
  d: number;
  rede: number;
  presa: boolean;
  /** Para onde seguem os vizinhos (ordem de quem começa no mesmo lugar). */
  rumo: number;
  alvos: Array<[Ponto[], number]>;
}

/**
 * Reparte os trechos paralelos na largura livre (`c` = 0 move os trechos em pé em x; `c` = 1 os deitados em z). A ordem
 * entre eles se mantém; onde não cabe com a folga, só a cadeia apertada aperta. As saídas dos bornes não se movem.
 */
function repartir(caminhos: ReadonlyMap<string, Ponto[]>, c: 0 | 1, o: OpcoesGrade, redes: ReadonlyMap<string, number>, diametros: ReadonlyMap<string, number>): void {
  const l = c === 0 ? 1 : 0;
  const [minimo, maximo] = c === 0 ? [o.xMin, o.xMax] : [o.zMin, o.zMax];
  const girar = (r: RetanguloGrade) => (c === 0 ? { c0: r.x0, c1: r.x1, l0: r.z0, l1: r.z1 } : { c0: r.z0, c1: r.z1, l0: r.x0, l1: r.x1 });
  const modulos = o.modulos.map(girar);
  const barras = o.barras.map(girar);
  const faixas: Faixa[] = [];
  for (const [id, pts] of caminhos) {
    // Saída comprida: só o começo junto do borne fica preso; o resto pode sair de lado com um degrau.
    for (const fim of [false, true]) {
      if (pts.length < 2) break;
      const i = fim ? pts.length - 1 : 0;
      const borne = pts[i]!;
      const outro = pts[fim ? i - 1 : 1]!;
      if (Math.abs(borne[c] - outro[c]) > 1e-6) continue;
      const sinal = Math.sign(outro[l] - borne[l]);
      const q: Ponto = [borne[0], borne[1]];
      q[l] += sinal * SAIDA_MINIMA_MM;
      // O degrau nunca cai dentro de uma barra (ali o condutor só atravessa).
      for (const r of o.barras) {
        if (q[0] > r.x0 - 0.5 && q[0] < r.x1 + 0.5 && q[1] > r.z0 - 0.5 && q[1] < r.z1 + 0.5) q[l] = (l === 0 ? (sinal > 0 ? r.x1 : r.x0) : (sinal > 0 ? r.z1 : r.z0)) + sinal * 1;
      }
      if (Math.abs(outro[l] - borne[l]) <= Math.abs(q[l] - borne[l]) + SAIDA_MINIMA_MM) continue;
      pts.splice(fim ? i : 1, 0, [q[0], q[1]], [q[0], q[1]]);
    }
    const n = pts.length;
    const d = diametros.get(id)!;
    const extra = Math.max(0, Math.min(d, DIAMETRO_MAXIMO_NA_GRADE_MM) / 2 - 1);
    for (let i = 0; i + 1 < n; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (Math.abs(a[c] - b[c]) > 1e-6 || Math.abs(a[l] - b[l]) <= 1e-6) continue;
      const pos = a[c];
      const de = Math.min(a[l], b[l]);
      const ate = Math.max(a[l], b[l]);
      let lo = Math.min(minimo, pos);
      let hi = Math.max(maximo, pos);
      let presa = i === 0 || i === n - 2;
      const limitar = (r: { c0: number; c1: number }): void => {
        if (pos > r.c0 + 1e-6 && pos < r.c1 - 1e-6) presa = true;
        else if (r.c0 + r.c1 < 2 * pos) lo = Math.max(lo, Math.min(pos, r.c1 + extra));
        else hi = Math.min(hi, Math.max(pos, r.c0 - extra));
      };
      for (const r of modulos) if (r.l0 < ate - 0.01 && r.l1 > de + 0.01) limitar(r);
      for (const r of barras) {
        // Barra ao longo do trecho limita como um módulo; barra atravessada só onde as curvas cairiam dentro dela.
        const aoLongo = r.l1 - r.l0 >= r.c1 - r.c0;
        const curvaDentro = (de > r.l0 && de < r.l1) || (ate > r.l0 && ate < r.l1);
        if (aoLongo ? r.l0 < ate - 0.01 && r.l1 > de + 0.01 : curvaDentro && (pos <= r.c0 || pos >= r.c1)) limitar(r);
      }
      // Quem encosta na saída do borne não passa para o outro lado dele.
      for (const [vizinho, ponta] of [[1, 0], [n - 3, n - 1]] as const) {
        if (i !== vizinho || n < 4) continue;
        const borne = pts[ponta]![c];
        if (pos > borne) lo = Math.max(lo, Math.min(pos, borne + 3));
        else hi = Math.min(hi, Math.max(pos, borne - 3));
      }
      const rumo = (i > 0 ? Math.sign(pts[i - 1]![c] - pos) : 0) + (i + 2 < n ? Math.sign(pts[i + 2]![c] - pos) : 0);
      faixas.push({ pos, de, ate, lo, hi, d, rede: redes.get(id)!, presa, rumo, alvos: [[pts, i]] });
    }
  }
  faixas.sort((p, q) => p.pos - q.pos || p.rede - q.rede || p.de - q.de);
  // O tronco de um mesmo condutor anda junto.
  const juntas: Faixa[] = [];
  for (const f of faixas) {
    let casou = false;
    for (let j = juntas.length - 1; j >= 0 && f.pos - juntas[j]!.pos < 0.05; j--) {
      const g = juntas[j]!;
      if (g.rede !== f.rede || Math.min(g.ate, f.ate) - Math.max(g.de, f.de) <= 0) continue;
      g.de = Math.min(g.de, f.de);
      g.ate = Math.max(g.ate, f.ate);
      g.lo = Math.max(g.lo, f.lo);
      g.hi = Math.min(g.hi, f.hi);
      g.d = Math.max(g.d, f.d);
      g.presa ||= f.presa;
      g.alvos.push(...f.alvos);
      casou = true;
      break;
    }
    if (!casou) juntas.push(f);
  }
  for (const f of juntas) if (f.presa) { f.lo = f.pos; f.hi = f.pos; }
  juntas.sort((p, q) => p.pos - q.pos || p.rumo - q.rumo || p.de + p.ate - q.de - q.ate || p.rede - q.rede);

  const n = juntas.length;
  const antes: Array<Array<[number, number]>> = Array.from({ length: n }, () => []);
  const depois: Array<Array<[number, number]>> = Array.from({ length: n }, () => []);
  const porInicio = juntas.map((_, i) => i).sort((i, j) => juntas[i]!.de - juntas[j]!.de);
  let abertos: number[] = [];
  for (const x of porInicio) {
    const f = juntas[x]!;
    abertos = abertos.filter((y) => juntas[y]!.ate - f.de > 0.5);
    for (const y of abertos) {
      const i = x < y ? x : y;
      const j = x < y ? y : x;
      const a = juntas[i]!;
      const b = juntas[j]!;
      if (a.rede === b.rede || (a.presa && b.presa) || f.ate - f.de <= 0.5) continue;
      const soma = a.d + b.d;
      const sep = soma / 2 + Math.min(o.folga, soma / 3);
      // Corredores que não se alcançam (há um módulo no meio) não se empurram.
      if (a.hi + sep < b.lo || b.lo > a.hi + sep) continue;
      antes[j]!.push([i, sep]);
      depois[i]!.push([j, sep]);
    }
    abertos.push(x);
  }
  const aperto = new Float64Array(n).fill(1);
  const vao = (i: number, j: number, sep: number): number => sep * Math.min(aperto[i]!, aperto[j]!);
  const L = new Float64Array(n);
  const U = new Float64Array(n);
  const deQuem = new Int32Array(n);
  const paraQuem = new Int32Array(n);
  for (let volta = 0; ; volta++) {
    for (let i = 0; i < n; i++) {
      L[i] = juntas[i]!.lo;
      deQuem[i] = -1;
      for (const [j, sep] of antes[i]!) if (L[j]! + vao(i, j, sep) > L[i]!) { L[i] = L[j]! + vao(i, j, sep); deQuem[i] = j; }
    }
    for (let i = n - 1; i >= 0; i--) {
      U[i] = juntas[i]!.hi;
      paraQuem[i] = -1;
      for (const [j, sep] of depois[i]!) if (U[j]! - vao(i, j, sep) < U[i]!) { U[i] = U[j]! - vao(i, j, sep); paraQuem[i] = j; }
    }
    const apertar = new Set<number>();
    for (let i = 0; i < n; i++) {
      if (L[i]! <= U[i]! + 1e-6) continue;
      for (let j = i; j >= 0; j = deQuem[j]!) apertar.add(j);
      for (let j = paraQuem[i]!; j >= 0; j = paraQuem[j]!) apertar.add(j);
    }
    let mudou = false;
    for (const i of apertar) {
      const novo = Math.max(APERTO_MINIMO, aperto[i]! * 0.8);
      mudou ||= novo < aperto[i]!;
      aperto[i] = novo;
    }
    if (!mudou) break;
  }
  const esquerda = new Float64Array(n);
  const direita = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let v = Math.max(L[i]!, Math.min(juntas[i]!.pos, U[i]!));
    for (const [j, sep] of antes[i]!) v = Math.max(v, esquerda[j]! + vao(i, j, sep));
    esquerda[i] = v;
  }
  for (let i = n - 1; i >= 0; i--) {
    let v = Math.min(U[i]!, Math.max(juntas[i]!.pos, L[i]!));
    for (const [j, sep] of depois[i]!) v = Math.min(v, direita[j]! - vao(i, j, sep));
    direita[i] = v;
  }
  for (let i = 0; i < n; i++) {
    const f = juntas[i]!;
    if (f.presa) continue;
    const v = Math.min(f.hi, Math.max(f.lo, (esquerda[i]! + direita[i]!) / 2));
    for (const [pts, k] of f.alvos) { pts[k]![c] = v; pts[k + 1]![c] = v; }
  }
}

/** Menor distância entre os eixos de dois condutores paralelos diferentes (abaixo disso leriam como um só). */
const VAO_VISIVEL_MM = 0.7;
/** Abaixo deste vão os dois desenhos sairiam como fios de cabelo: o trecho mais curto procura outro lugar. */
const VAO_APERTADO_MM = 1.3;

/**
 * Último recurso dos corredores lotados: trechos de condutores diferentes que ainda caíram um sobre o outro se afastam
 * um mínimo (a espessura desenhada acompanha em `afinarVizinhos`).
 */
function desencostar(caminhos: Map<string, Ponto[]>, redes: ReadonlyMap<string, number>, o: OpcoesGrade): void {
  interface Seg { id: string; i: number; n: number; pos: number; de: number; ate: number; rede: number }
  const terminais = new Map(o.fios.map((f) => [f.id, f] as const));
  for (const c of [0, 1, 0] as const) {
    const l = c === 0 ? 1 : 0;
    const [minimo, maximo] = c === 0 ? [o.xMin, o.xMax] : [o.zMin, o.zMax];
    for (let volta = 0; volta < 8; volta++) {
      const segs: Seg[] = [];
      for (const [id, pts] of caminhos) {
        for (let i = 0; i + 1 < pts.length; i++) {
          const a = pts[i]!;
          const b = pts[i + 1]!;
          if (Math.abs(a[c] - b[c]) > 1e-6 || Math.abs(a[l] - b[l]) <= 0.5) continue;
          segs.push({ id, i, n: pts.length, pos: a[c], de: Math.min(a[l], b[l]), ate: Math.max(a[l], b[l]), rede: redes.get(id)! });
        }
      }
      // Trechos por faixa de 2 mm: só as faixas vizinhas podem encostar.
      const faixas = new Map<number, Seg[]>();
      const guardar = (s: Seg): void => {
        const k = Math.floor(s.pos / 2);
        const lista = faixas.get(k);
        if (lista) lista.push(s);
        else faixas.set(k, [s]);
      };
      for (const s of segs) guardar(s);
      const sobre = (s: Seg, pos: number, minimoVao: number): boolean => {
        for (let k = Math.floor((pos - minimoVao) / 2); k <= Math.floor((pos + minimoVao) / 2); k++) {
          for (const t of faixas.get(k) ?? []) {
            if (Math.abs(t.pos - pos) < minimoVao - 1e-6 && t.rede !== s.rede && Math.min(s.ate, t.ate) - Math.max(s.de, t.de) > 0.5) return true;
          }
        }
        return false;
      };
      // Deslocar não pode levar o trecho, nem os vizinhos que esticam com ele, para dentro de um módulo.
      const cruza = (p: Ponto, q: Ponto, r: RetanguloGrade, m: number): boolean =>
        Math.max(p[0], q[0]) > r.x0 + m && Math.min(p[0], q[0]) < r.x1 - m && Math.max(p[1], q[1]) > r.z0 + m && Math.min(p[1], q[1]) < r.z1 - m;
      // Barra só conta para quem correria ao longo dela.
      const toca = (p: Ponto, q: Ponto): boolean => o.modulos.some((r) => cruza(p, q, r, 0.5)) || o.barras.some((r) =>
        (r.x1 - r.x0 >= r.z1 - r.z0) === (Math.abs(p[1] - q[1]) <= 1e-6) && cruza(p, q, r, 0));
      const livre = (s: Seg, pos: number): boolean => {
        if (pos < minimo || pos > maximo) return false;
        const pts = caminhos.get(s.id)!;
        // A saída só se mexe dentro do próprio borne.
        const fio = terminais.get(s.id)!;
        for (const [encosta, p] of [[s.i === 0, fio.a], [s.i === pts.length - 2, fio.b]] as const) {
          if (encosta && Math.abs(pos - (c === 0 ? p.x : p.z)) > Math.min(p.meiaJanela, 6.5)) return false;
        }
        const novo = (i: number): Ponto => { const q: Ponto = [pts[i]![0], pts[i]![1]]; q[c] = pos; return q; };
        const a = novo(s.i);
        const b = novo(s.i + 1);
        for (const [p, q, antes] of [[a, b, [pts[s.i]!, pts[s.i + 1]!]], [pts[s.i - 1], a, [pts[s.i - 1], pts[s.i]]], [b, pts[s.i + 2], [pts[s.i + 1], pts[s.i + 2]]]] as Array<[Ponto?, Ponto?, Array<Ponto | undefined>?]>) {
          if (p && q && toca(p, q) && !toca(antes![0]!, antes![1]!)) return false;
        }
        return true;
      };
      const mexidos = new Set<string>();
      const saida = (s: Seg): boolean => s.i === 0 || s.i === s.n - 2;
      // Os curtos cedem primeiro: um toco não afina um condutor comprido.
      for (const s of [...segs].sort((p, q) => p.ate - p.de - (q.ate - q.de))) {
        if (!sobre(s, s.pos, VAO_APERTADO_MM)) continue;
        // Quem é saída de borne (mexe o pino dentro do terminal) só entra na segunda volta.
        if (saida(s) && volta === 0) continue;
        let destino: number | undefined;
        // Primeiro um lugar com vão que se vê; num corredor cheio, um fio de cabelo basta para não coincidir.
        for (const folgaMinima of [VAO_APERTADO_MM * 1.6, VAO_APERTADO_MM, VAO_VISIVEL_MM, VAO_VISIVEL_MM / 4]) {
          for (let k = 1; k <= (folgaMinima > 1 ? 4 : folgaMinima > 0.5 ? 8 : 60) && destino === undefined; k++) {
            for (const sinal of [1, -1]) {
              const v = s.pos + sinal * k * folgaMinima;
              if (!sobre(s, v, folgaMinima) && livre(s, v)) { destino = v; break; }
            }
          }
        }
        if (destino === undefined) continue;
        const pts = caminhos.get(s.id)!;
        pts[s.i]![c] = destino;
        pts[s.i + 1]![c] = destino;
        mexidos.add(s.id);
        const antiga = faixas.get(Math.floor(s.pos / 2))!;
        antiga.splice(antiga.indexOf(s), 1);
        s.pos = destino;
        guardar(s);
      }
      // Os índices dos trechos valem até o fim da volta: a limpeza vem depois.
      for (const id of mexidos) caminhos.set(id, limpar(caminhos.get(id)!));
      if (mexidos.size === 0 && volta > 0) break;
    }
  }
}

/** Roteia todos os fios. Puro: mesma entrada, mesma saída. */
export function rotearNaGrade(o: OpcoesGrade): ResultadoGrade {
  const caminhos = new Map<string, Array<[number, number]>>();
  const espessuras = new Map<string, number[]>();
  const diametros = new Map<string, number>();
  if (o.fios.length === 0) return { caminhos, diametros, espessuras };

  // Pinos e grade.
  const folga = Math.max(0.2, o.folga);
  const posicoes = pinosDosTerminais(o.fios);
  const redes = new Map<string, number>();
  const nomesDeRede = new Map<string, number>();
  const planos: Plano[] = o.fios.map((fio) => {
    const chave = fio.tronco !== undefined ? `t:${fio.tronco}` : `f:${fio.id}`;
    let rede = nomesDeRede.get(chave);
    if (rede === undefined) { rede = nomesDeRede.size; nomesDeRede.set(chave, rede); }
    redes.set(fio.id, rede);
    const raio = Math.min(fio.diametro, DIAMETRO_MAXIMO_NA_GRADE_MM) / 2;
    const pino = (ponta: 'a' | 'b'): Pino => {
      const [x, z] = posicoes.get(fio.id)![ponta];
      const sentido = sentidoLivre(x, z, fio[ponta].sentido, o);
      const [sx, sz] = saidaDoPino(x, z, sentido, o, Math.max(0, raio - 2));
      return { x, z, sentido, sx, sz };
    };
    return { fio, rede, raio, a: pino('a'), b: pino('b'), nos: [], marcas: [], doCaminho: 0 };
  });

  const xs = linhas(o.xMin, o.xMax);
  const zs = linhas(o.zMin, o.zMax);
  const nx = xs.length;
  const nz = zs.length;
  const total = nx * nz;

  // Barras: 1 = corre por cima em x (proibido), 2 = corre por cima em z, 4 = dentro de barra. Perto de parede ou
  // módulo o caminho custa um pouco mais, para não encostar tudo.
  const barra = new Uint8Array(total);
  const junto = new Float32Array(total).fill(0);
  const dentro = (r: RetanguloGrade, m: number, fn: (n: number) => void): void => {
    for (let k = indiceDe(zs, r.z0 - m); k < nz && zs[k]! < r.z1 + m; k++) {
      if (zs[k]! <= r.z0 - m) continue;
      for (let i = indiceDe(xs, r.x0 - m); i < nx && xs[i]! < r.x1 + m; i++) if (xs[i]! > r.x0 - m) fn(k * nx + i);
    }
  };
  for (const r of o.modulos) dentro(r, 4, (n) => { junto[n] = 0.25; });
  for (const r of o.barras) {
    const deitada = r.x1 - r.x0 >= r.z1 - r.z0;
    dentro(r, 1.5, (n) => { barra[n] = barra[n]! | 4 | (deitada ? 1 : 2); });
  }
  for (let k = 0; k < nz; k++) {
    for (let i = 0; i < nx; i++) {
      if (xs[i]! - o.xMin < 3 || o.xMax - xs[i]! < 3 || zs[k]! - o.zMin < 3 || o.zMax - zs[k]! < 3) junto[k * nx + i] = Math.max(junto[k * nx + i]!, 0.15);
    }
  }
  const mascaras = new Map<number, Uint8Array>();
  const bloqueados = (raio: number): Uint8Array => {
    const extra = Math.max(0, Math.round((raio - 2) * 2) / 2);
    let m = mascaras.get(extra);
    if (!m) {
      const nova = new Uint8Array(total);
      for (const r of o.modulos) dentro(r, extra, (n) => { nova[n] = 1; });
      mascaras.set(extra, nova);
      m = nova;
    }
    return m;
  };

  // Ocupação por eixo (0 = correndo em x, 1 = em z): quantas redes passam. As linhas vizinhas já distam mais que a
  // soma dos raios, então só o mesmo nó disputa.
  const ocupa = [new Uint16Array(total), new Uint16Array(total)];
  const historia = [new Float32Array(total), new Float32Array(total)];
  const daRede: Array<Map<number, number>> = Array.from({ length: nomesDeRede.size }, () => new Map());
  const marcar = (p: Plano, chave: number): void => {
    const mapa = daRede[p.rede]!;
    const ja = mapa.get(chave) ?? 0;
    mapa.set(chave, ja + 1);
    p.marcas.push(chave);
    if (ja === 0) ocupa[chave & 1]![chave >> 1]! += 1;
  };
  const desmarcar = (p: Plano): void => {
    const mapa = daRede[p.rede]!;
    for (const chave of p.marcas) {
      const ja = mapa.get(chave)!;
      if (ja > 1) { mapa.set(chave, ja - 1); continue; }
      mapa.delete(chave);
      ocupa[chave & 1]![chave >> 1]! -= 1;
    }
    p.marcas = [];
  };

  // Nós já ocupados pela rede de quem está sendo medido (não disputam com ela mesma).
  const proprio = new Uint32Array(total * 2);
  let vez = 0;
  const assumir = (p: Plano): void => {
    vez += 1;
    for (const chave of daRede[p.rede]!.keys()) proprio[chave] = vez;
  };

  /** Quantos condutores de outras redes passam pelo nó `n` correndo no eixo `e`. */
  const disputa = (n: number, e: number): number => ocupa[e]![n]! - (proprio[n * 2 + e] === vez ? 1 : 0);

  // Regiões livres de cada máscara: pontas em regiões diferentes dispensam procurar passagem que não existe.
  const regioes = new Map<Uint8Array, Int32Array>();
  const regiaoDe = (mask: Uint8Array): Int32Array => {
    let r = regioes.get(mask);
    if (r) return r;
    r = new Int32Array(total);
    const pilha: number[] = [];
    let nome = 0;
    for (let semente = 0; semente < total; semente++) {
      if (mask[semente] || r[semente]) continue;
      r[semente] = ++nome;
      pilha.push(semente);
      while (pilha.length) {
        const n = pilha.pop()!;
        const i = n % nx;
        for (const m of [i > 0 ? n - 1 : -1, i + 1 < nx ? n + 1 : -1, n - nx, n + nx]) {
          if (m >= 0 && m < total && !mask[m] && !r[m]) { r[m] = nome; pilha.push(m); }
        }
      }
    }
    regioes.set(mask, r);
    return r;
  };

  const noDe = (x: number, z: number): number => indiceDe(zs, z) * nx + indiceDe(xs, x);

  /** Marca a saída reta do terminal (do pino ao primeiro ponto livre). */
  const marcarSaida = (p: Plano, pino: Pino): void => {
    const emPe = vertical(pino.sentido);
    if (emPe) {
      const i = indiceDe(xs, pino.sx);
      const [a, b] = [Math.min(pino.z, pino.sz), Math.max(pino.z, pino.sz)];
      for (let k = indiceDe(zs, a); k < nz && zs[k]! <= b + 1e-6; k++) if (zs[k]! >= a - 1e-6) marcar(p, (k * nx + i) * 2 + 1);
    } else {
      const k = indiceDe(zs, pino.sz);
      const [a, b] = [Math.min(pino.x, pino.sx), Math.max(pino.x, pino.sx)];
      for (let i = indiceDe(xs, a); i < nx && xs[i]! <= b + 1e-6; i++) if (xs[i]! >= a - 1e-6) marcar(p, (k * nx + i) * 2);
    }
  };

  // Corredores fixados pela pessoa: fora do lado escolhido, subir ou descer custa caro.
  const bordaEsquerda = o.modulos.length ? Math.min(...o.modulos.map((r) => r.x0)) : (o.xMin + o.xMax) / 2;
  const bordaDireita = o.modulos.length ? Math.max(...o.modulos.map((r) => r.x1)) : (o.xMin + o.xMax) / 2;

  const custo = new Float64Array(total * 2);
  const veio = new Int32Array(total * 2);
  const visto = new Uint32Array(total * 2);
  const fechado = new Uint32Array(total * 2);
  let geracao = 0;
  const fila = new Fila();
  const faltaX = new Float64Array(nx);
  const faltaZ = new Float64Array(nz);

  const buscar = (p: Plano, pena: number, atravessar: boolean): number[] | null => {
    geracao += 1;
    fila.n = 0;
    const mask = bloqueados(p.raio);
    const inicio = noDe(p.a.sx, p.a.sz);
    const fim = noDe(p.b.sx, p.b.sz);
    const fx = xs[fim % nx]!;
    const fz = zs[(fim - (fim % nx)) / nx]!;
    assumir(p);
    const tronco = p.fio.tronco !== undefined;
    const peso = tronco ? 0.85 : 1;
    // Falta a distância em ângulo reto e, fora da mesma linha, ao menos uma curva; o leve excesso desempata os caminhos
    // de mesmo custo e poupa busca.
    for (let i = 0; i < nx; i++) faltaX[i] = Math.abs(xs[i]! - fx);
    for (let k = 0; k < nz; k++) faltaZ[k] = Math.abs(zs[k]! - fz);
    const h = (i: number, k: number): number => {
      const dx = faltaX[i]!;
      const dz = faltaZ[k]!;
      return ((dx + dz) * peso + (dx > 0.01 && dz > 0.01 ? CUSTO_CURVA : 0)) * PRESSA;
    };
    const eixoA = vertical(p.a.sentido) ? 1 : 0;
    const eixoB = vertical(p.b.sentido) ? 1 : 0;
    const primeiro = inicio * 2 + eixoA;
    custo[primeiro] = 0;
    visto[primeiro] = geracao;
    veio[primeiro] = -1;
    fila.por(h(inicio % nx, (inicio - (inicio % nx)) / nx), primeiro);
    // O estado final extra (curva na chegada) sai da fila com o custo da curva.
    let melhor = -1;
    let melhorCusto = Infinity;
    while (fila.n > 0) {
      const s = fila.tirar();
      if (fechado[s] === geracao) continue;
      fechado[s] = geracao;
      const n = s >> 1;
      const eixo = s & 1;
      const g = custo[s]!;
      const i = n % nx;
      const k = (n - i) / nx;
      if (g + h(i, k) >= melhorCusto) break;
      if (n === fim) {
        const chegada = g + (eixo === eixoB ? 0 : CUSTO_CURVA);
        if (chegada < melhorCusto) { melhorCusto = chegada; melhor = s; }
        continue;
      }
      for (let dir = 0; dir < 4; dir++) {
        const e = dir < 2 ? 0 : 1;
        const passo = dir & 1 ? -1 : 1;
        const i2 = e === 0 ? i + passo : i;
        const k2 = e === 1 ? k + passo : k;
        if (i2 < 0 || k2 < 0 || i2 >= nx || k2 >= nz) continue;
        const m = k2 * nx + i2;
        const emModulo = mask[m] === 1 && m !== fim;
        if (emModulo && !atravessar) continue;
        const b = barra[m]!;
        // Correr ao longo de uma barra não vale nem para entrar nem para sair dela (só na saída do próprio borne).
        if ((b | (n === inicio ? 0 : barra[n]!)) & (e === 0 ? 1 : 2) && m !== fim) continue;
        const s2 = m * 2 + e;
        if (fechado[s2] === geracao) continue;
        const len = e === 0 ? Math.abs(xs[i2]! - xs[i]!) : Math.abs(zs[k2]! - zs[k]!);
        const meu = proprio[s2] === vez;
        let c = len * (meu && tronco ? 0.85 : (1 + junto[m]! + (b & 4 ? 1 : 0)) * (1 + historia[e]![m]!));
        if (e === 1 && p.fio.lado) {
          const x = xs[i2]!;
          if (p.fio.lado === 'esquerda' ? x > bordaEsquerda : x < bordaDireita) c += len * 6;
        }
        if (emModulo) c += len * CUSTO_ATRAVESSAR;
        // Quem tem de atravessar atravessa reto: curva escondida atrás de módulo é o que mais custa.
        if (atravessar && e !== eixo && mask[n] === 1) c += CUSTO_ATRAVESSAR * 40;
        const d = disputa(m, e);
        if (d > 0) c += (len + 2) * pena * d;
        if (ocupa[1 - e]![m]! > 0 && proprio[m * 2 + 1 - e] !== vez) c += CUSTO_CRUZAMENTO;
        if (e !== eixo) {
          c += CUSTO_CURVA;
          // A curva ocupa o nó nos dois eixos.
          const d2 = disputa(n, e);
          if (d2 > 0) c += 2 * pena * d2;
        }
        const g2 = g + c;
        if (visto[s2] !== geracao || g2 < custo[s2]!) {
          visto[s2] = geracao;
          custo[s2] = g2;
          veio[s2] = s;
          fila.por(g2 + h(i2, k2), s2);
        }
      }
    }
    if (melhor < 0) return null;
    const nos: number[] = [];
    for (let s = melhor; s >= 0; s = veio[s]!) nos.push(s >> 1);
    return nos.reverse();
  };

  /** Marca o caminho: cada passo nos dois nós, no eixo em que anda. */
  const marcarCaminho = (p: Plano): void => {
    for (let j = 0; j + 1 < p.nos.length; j++) {
      const a = p.nos[j]!;
      const b = p.nos[j + 1]!;
      const e = Math.abs(a - b) === 1 && Math.floor(a / nx) === Math.floor(b / nx) ? 0 : 1;
      marcar(p, a * 2 + e);
      marcar(p, b * 2 + e);
    }
  };
  const tracar = (p: Plano, pena: number): void => {
    desmarcar(p);
    marcarSaida(p, p.a);
    marcarSaida(p, p.b);
    p.doCaminho = p.marcas.length;
    if (p.cercado === undefined) {
      const mask = bloqueados(p.raio);
      const regiao = regiaoDe(mask);
      const a = noDe(p.a.sx, p.a.sz);
      const b = noDe(p.b.sx, p.b.sz);
      p.cercado = !mask[a] && !mask[b] && regiao[a] !== regiao[b];
    }
    let nos = p.cercado ? null : buscar(p, pena, false);
    if (!nos) {
      // Sem passagem livre (terminal cercado): o caminho que menos entra em módulo.
      p.cercado = true;
      nos = buscar(p, pena, true);
    }
    if (nos) p.nos = nos;
    else {
      // Só barras no meio: um cotovelo simples entre as duas saídas.
      const a = noDe(p.a.sx, p.a.sz);
      const b = noDe(p.b.sx, p.b.sz);
      const canto = Math.floor(a / nx) * nx + (b % nx);
      const reta = (de: number, ate: number, salto: number): number[] => {
        const out: number[] = [];
        for (let n = de; n !== ate; n += Math.sign(ate - de) * salto) out.push(n);
        return out;
      };
      p.nos = [...reta(a, canto, 1), ...reta(canto, b, nx), b];
    }
    marcarCaminho(p);
  };
  /** Lugares do caminho (fora as saídas dos bornes) divididos com outra rede. */
  const emDisputa = (p: Plano): number[] => {
    assumir(p);
    const out: number[] = [];
    for (let i = p.doCaminho; i < p.marcas.length; i++) {
      const chave = p.marcas[i]!;
      if (disputa(chave >> 1, chave & 1) > 0) out.push(chave);
    }
    return out;
  };

  // As saídas de todos os terminais já ocupam o lugar antes do primeiro caminho.
  for (const p of planos) {
    marcarSaida(p, p.a);
    marcarSaida(p, p.b);
  }
  const distancia = (p: Plano): number => Math.abs(p.a.sx - p.b.sx) + Math.abs(p.a.sz - p.b.sz);
  const ordem = [...planos].sort((p, q) =>
    (p.fio.ordem ?? Number.MAX_SAFE_INTEGER) - (q.fio.ordem ?? Number.MAX_SAFE_INTEGER) || distancia(p) - distancia(q) || p.fio.id.localeCompare(q.fio.id));
  let pena = PENA_INICIAL;
  for (const p of ordem) tracar(p, pena);
  for (let volta = 0; volta < VOLTAS_DE_DISPUTA; volta++) {
    pena *= 2;
    let brigas = 0;
    for (const p of ordem) {
      const onde = emDisputa(p);
      if (onde.length === 0) continue;
      brigas += 1;
      for (const chave of onde) historia[chave & 1]![chave >> 1]! += 0.25;
      tracar(p, pena);
    }
    if (brigas === 0) break;
  }

  // Nós → pontos, repartição dos paralelos nos corredores e espessuras.
  const finos = new Map(o.fios.map((f) => [f.id, f.diametro] as const));
  for (const p of planos) caminhos.set(p.fio.id, emPontos(p, p.nos.map((n) => [xs[n % nx]!, zs[(n - (n % nx)) / nx]!] as Ponto), o.modulos));
  for (const c of [0, 1, 0, 1] as const) {
    repartir(caminhos, c, { ...o, folga }, redes, finos);
    for (const [id, pts] of caminhos) caminhos.set(id, limpar(pts));
  }
  desencostar(caminhos, redes, o);
  for (const f of o.fios) espessuras.set(f.id, new Array<number>(caminhos.get(f.id)!.length - 1).fill(f.diametro));
  afinarVizinhos(caminhos, espessuras, redes, o.folga);
  for (const f of o.fios) diametros.set(f.id, Math.min(f.diametro, ...espessuras.get(f.id)!));
  return { caminhos, diametros, espessuras };
}
