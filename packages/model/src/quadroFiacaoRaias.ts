/*
 * Raias da fiação do quadro (ficha quadro-ligacoes-visiveis): o interior visto de frente é dividido em faixas
 * horizontais livres (acima, entre e abaixo das fileiras de módulos) e em colunas verticais que passam pelos vãos entre
 * módulos ou pelos corredores laterais. Cada fio faz pino vertical → raia horizontal → coluna → raia horizontal → pino
 * vertical, e nenhuma raia é dividida por dois trechos que se sobrepõem: na projeção frontal não há condutor
 * coincidente nem escondido atrás de módulo. Este arquivo tem só o cálculo plano (x, z em mm), puro e determinístico.
 */

export interface RetanguloRaia {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Sentido em que o condutor deixa o terminal. */
export type SentidoPino = 'cima' | 'baixo' | 'esquerda' | 'direita';

export interface PontaRaia {
  /** Identidade do terminal: dois fios no mesmo terminal recebem pinos vizinhos. */
  terminal: string;
  x: number;
  z: number;
  sentido: SentidoPino;
  /** Quanto o pino pode se afastar do centro do terminal. */
  meiaJanela: number;
}

export interface FioRaia {
  id: string;
  a: PontaRaia;
  b: PontaRaia;
  diametro: number;
  ordem?: number;
  /** Fios do mesmo tronco (pente) saem juntos do terminal `a` e dividem as raias: é o mesmo condutor físico. */
  tronco?: string;
  /** Corredor lateral fixado pela pessoa. */
  lado?: 'esquerda' | 'direita';
}

export interface OpcoesRaias {
  /** Largura e altura internas úteis (limites das raias). */
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  modulos: readonly RetanguloRaia[];
  barras: readonly RetanguloRaia[];
  fios: readonly FioRaia[];
  folga: number;
}

export interface ResultadoRaias {
  /** Caminho plano de cada fio, do terminal `a` ao terminal `b`. */
  caminhos: Map<string, Array<[number, number]>>;
  /** Diâmetro desenhado: o real, reduzido quando as raias ficam mais juntas que ele. */
  diametros: Map<string, number>;
  /** Espessura de cada trecho do caminho; `diametros` é a menor delas. */
  espessuras: Map<string, number[]>;
  /** Faixas horizontais usadas, de cima para baixo. */
  faixas: Array<{ z0: number; z1: number }>;
}

interface Intervalo {
  a: number;
  b: number;
}

const sobrepoem = (a0: number, a1: number, b0: number, b1: number, folga: number): boolean => a0 < b1 + folga && b0 < a1 + folga;

/** Fileiras: união dos intervalos verticais dos módulos, de cima para baixo. */
function fileirasDosModulos(modulos: readonly RetanguloRaia[]): Intervalo[] {
  const ordenados = [...modulos].sort((p, q) => q.z1 - p.z1 || q.z0 - p.z0);
  const out: Intervalo[] = [];
  for (const m of ordenados) {
    const ultima = out[out.length - 1];
    if (ultima && m.z1 > ultima.a + 1e-6) ultima.a = Math.min(ultima.a, m.z0);
    else out.push({ a: m.z0, b: m.z1 });
  }
  return out;
}

/** Faixa livre `i` fica acima da fileira `i`; a última fica abaixo de todas. */
function faixasLivres(o: OpcoesRaias): Array<{ z0: number; z1: number }> {
  const filas = fileirasDosModulos(o.modulos);
  if (filas.length === 0) return [{ z0: o.zMin, z1: o.zMax }];
  const faixas: Array<{ z0: number; z1: number }> = [{ z0: filas[0]!.b, z1: o.zMax }];
  for (let i = 1; i < filas.length; i++) faixas.push({ z0: filas[i]!.b, z1: filas[i - 1]!.a });
  faixas.push({ z0: o.zMin, z1: filas[filas.length - 1]!.a });
  return faixas;
}

/** Faixa em que o pino de uma ponta entra. */
function faixaDaPonta(faixas: ReadonlyArray<{ z0: number; z1: number }>, p: PontaRaia): number {
  if (p.sentido === 'cima') {
    for (let i = faixas.length - 1; i >= 0; i--) if (faixas[i]!.z1 > p.z + 0.5) return i;
    return 0;
  }
  if (p.sentido === 'baixo') {
    for (let i = 0; i < faixas.length; i++) if (faixas[i]!.z0 < p.z - 0.5) return i;
    return faixas.length - 1;
  }
  let melhor = 0;
  let dist = Infinity;
  for (let i = 0; i < faixas.length; i++) {
    const f = faixas[i]!;
    const d = p.z < f.z0 ? f.z0 - p.z : p.z > f.z1 ? p.z - f.z1 : 0;
    if (d < dist) { dist = d; melhor = i; }
  }
  return melhor;
}

const vertical = (p: PontaRaia): boolean => p.sentido === 'cima' || p.sentido === 'baixo';

// ---------------------------------------------------------------------------------------------------------------------
// Pinos: posição x de cada trecho que sai de um terminal
// ---------------------------------------------------------------------------------------------------------------------

interface Pino {
  ponta: PontaRaia;
  faixa: number;
  desejado: number;
  /** Janela em que o pino ainda entra no(s) terminal(is). */
  min: number;
  max: number;
  /** Desempate entre pinos do mesmo terminal: quem segue para a esquerda fica à esquerda. */
  rumo: number;
  chave: string;
  x: number;
  /** Menor distância garantida até os pinos vizinhos. */
  passo: number;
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

/** Une intervalos abertos. */
function unir(intervalos: Array<[number, number]>): Array<[number, number]> {
  intervalos.sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  for (const [a, b] of intervalos) {
    const u = out[out.length - 1];
    if (u && a < u[1]) u[1] = Math.max(u[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** O ponto cai dentro de algum intervalo (lista unida e ordenada)? */
function dentro(intervalos: ReadonlyArray<readonly [number, number]>, x: number): boolean {
  let a = 0;
  let b = intervalos.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (intervalos[m]![1] <= x) a = m + 1;
    else b = m;
  }
  return a < intervalos.length && intervalos[a]![0] < x;
}

/** Índice do primeiro valor da lista ordenada maior ou igual a `x`. */
function primeiroAcima(valores: readonly number[], x: number): number {
  let a = 0;
  let b = valores.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if (valores[m]! < x) a = m + 1;
    else b = m;
  }
  return a;
}

const PASSO_MINIMO_MM = 0.3;

/** Maior passo (até `nominal`) em que `tentar` consegue, por bisseção; sem nenhum, o mínimo com valor nulo. */
function maiorPassoQueCabe<T>(nominal: number, tentar: (passo: number) => T | null): { passo: number; valor: T | null } {
  const inteiro = tentar(nominal);
  if (inteiro !== null) return { passo: nominal, valor: inteiro };
  let menor = PASSO_MINIMO_MM;
  let maior = nominal;
  let valor = tentar(menor);
  if (valor === null) return { passo: menor, valor };
  for (let i = 0; i < 6; i++) {
    const meio = (menor + maior) / 2;
    const v = tentar(meio);
    if (v === null) maior = meio;
    else {
      menor = meio;
      valor = v;
    }
  }
  return { passo: menor, valor };
}

/**
 * Atribui o x de cada pino de uma faixa. Cada pino fica na janela do próprio terminal; o passo só encolhe nos pinos que
 * disputam uma janela apertada, o resto da faixa mantém o passo cheio.
 */
function colocarPinos(pinos: Pino[], passoNominal: number, xMin: number, xMax: number): void {
  pinos.sort((p, q) => p.desejado - q.desejado || p.rumo - q.rumo || p.chave.localeCompare(q.chave));
  const dentroDoQuadro = (x: number): number => Math.min(xMax, Math.max(xMin, x));
  const baixo = pinos.map((p) => dentroDoQuadro(p.min));
  const alto = pinos.map((p) => dentroDoQuadro(p.max));
  const passos = pinos.map(() => passoNominal);
  const vaos = pinos.map((_, i) => (i + 1 < pinos.length ? passoNominal : 0));
  let cabe = false;
  for (let volta = 0; volta < 60 && !cabe; volta++) {
    // Cabe quando o menor x possível de cada pino (empurrado pelos da esquerda) não passa do limite dele.
    let minimo = -Infinity;
    let inicio = 0;
    const apertados = new Set<number>();
    cabe = true;
    for (let i = 0; i < pinos.length; i++) {
      const empurrado = minimo + (i > 0 ? vaos[i - 1]! : 0);
      if (baixo[i]! >= empurrado) { minimo = baixo[i]!; inicio = i; }
      else minimo = empurrado;
      if (minimo > alto[i]! + 1e-6) {
        cabe = false;
        for (let k = inicio; k <= i; k++) apertados.add(k);
        minimo = alto[i]!;
        inicio = i;
      }
    }
    for (const k of apertados) passos[k] = Math.max(PASSO_MINIMO_MM, passos[k]! * 0.88);
    for (let i = 0; i + 1 < pinos.length; i++) vaos[i] = Math.min(passos[i]!, passos[i + 1]!);
  }
  const xs = espalhar(pinos.map((p) => p.desejado), vaos);
  // Limites acumulados (esquerda → direita e de volta) mantêm a ordem ao prender cada pino na própria janela.
  const piso: number[] = [];
  for (let i = 0; i < pinos.length; i++) piso.push(Math.max(baixo[i]!, i > 0 ? piso[i - 1]! + vaos[i - 1]! : -Infinity));
  const teto: number[] = new Array<number>(pinos.length);
  for (let i = pinos.length - 1; i >= 0; i--) teto[i] = Math.min(alto[i]!, i + 1 < pinos.length ? teto[i + 1]! - vaos[i]! : Infinity);
  pinos.forEach((p, i) => {
    // Sem solução nem no passo mínimo, o pino não sai da própria janela (nunca é arrastado para longe do terminal).
    p.x = piso[i]! <= teto[i]! + 1e-6 ? Math.max(piso[i]!, Math.min(teto[i]!, xs[i]!)) : Math.max(baixo[i]!, Math.min(alto[i]!, xs[i]!));
    p.passo = Math.min(i > 0 ? vaos[i - 1]! : passoNominal, i + 1 < pinos.length ? vaos[i]! : passoNominal);
  });
}

// ---------------------------------------------------------------------------------------------------------------------
// Raias horizontais
// ---------------------------------------------------------------------------------------------------------------------

interface TrechoH {
  faixa: number;
  x0: number;
  x1: number;
  /** A raia precisa ficar acima de `acima` e abaixo de `abaixo` (pontas que entram na faixa). */
  acima: number;
  abaixo: number;
  /** 0 = só pinos vindos de cima; 1 = só de baixo; 2 = misto. */
  classe: 0 | 1 | 2;
  ordem: number;
  chave: string;
  z: number;
}

/**
 * Distribui os trechos de uma faixa em raias com passo `passo`; null quando não cabem. Trechos mais curtos ficam do
 * lado dos próprios pinos (aninham sem cruzar); trechos de extensão disjunta dividem a mesma raia.
 */
function distribuirFaixa(
  trechos: readonly TrechoH[],
  faixa: { z0: number; z1: number },
  barras: readonly RetanguloRaia[],
  fixos: ReadonlyArray<{ x0: number; x1: number; z: number }>,
  passo: number,
): number[] | null {
  // Raia não corre ao longo de barra deitada; cruzar uma barra em pé, pela frente, não esconde nada.
  const deitadas = barras.filter((b) => b.x1 - b.x0 >= b.z1 - b.z0);
  const n = Math.floor((faixa.z1 - faixa.z0) / passo + 1e-6);
  if (n < 1) return null;
  const sobra = faixa.z1 - faixa.z0 - n * passo;
  const zs = Array.from({ length: n }, (_, k) => faixa.z1 - sobra / 2 - (k + 0.5) * passo);
  const usados: Intervalo[][] = zs.map(() => []);
  const saida: number[] = new Array<number>(trechos.length);
  const ordem = trechos.map((_, i) => i).sort((i, j) => {
    const a = trechos[i]!;
    const b = trechos[j]!;
    return a.ordem - b.ordem || a.classe - b.classe || (a.x1 - a.x0) - (b.x1 - b.x0) || a.x0 - b.x0 || a.chave.localeCompare(b.chave);
  });
  for (const i of ordem) {
    const t = trechos[i]!;
    let achou = -1;
    for (let passoK = 0; passoK < n; passoK++) {
      const k = t.classe === 1 ? n - 1 - passoK : passoK;
      const z = zs[k]!;
      if (z <= t.acima + passo * 0.3 || z >= t.abaixo - passo * 0.3) continue;
      if (usados[k]!.some((u) => sobrepoem(t.x0, t.x1, u.a, u.b, passo - 1e-6))) continue;
      if (deitadas.some((b) => z > b.z0 - passo / 2 && z < b.z1 + passo / 2 && sobrepoem(t.x0, t.x1, b.x0, b.x1, 0))) continue;
      if (fixos.some((f) => Math.abs(f.z - z) < passo - 1e-6 && sobrepoem(t.x0, t.x1, f.x0, f.x1, passo))) continue;
      achou = k;
      break;
    }
    if (achou < 0) return null;
    usados[achou]!.push({ a: t.x0, b: t.x1 });
    saida[i] = zs[achou]!;
  }
  return saida;
}

/**
 * Último acerto das espessuras pela geometria final: onde dois trechos paralelos ficaram mais juntos que a espessura
 * deles (coluna rente a um pino, por exemplo), os dois afinam até sobrar vão entre eles.
 */
function afinarVizinhos(caminhos: ReadonlyMap<string, Array<[number, number]>>, espessuras: Map<string, number[]>, folga: number): void {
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
        if (a.id === b.id || vao <= 1e-4 || Math.min(a.ate, b.ate) - Math.max(a.de, b.de) <= 0.5) continue;
        const da = espessuras.get(a.id)!;
        const db = espessuras.get(b.id)!;
        const soma = da[a.i]! + db[b.i]!;
        // Vão pedido entre os eixos: metade da soma mais a folga (ou um terço da soma, o que for menor).
        const cabe = (soma * 5) / 6 <= vao ? soma : (soma / 3 <= folga ? (vao * 6) / 5 : Math.max((vao * 6) / 5, 2 * (vao - folga)));
        if (cabe >= soma) continue;
        da[a.i] = (da[a.i]! * cabe) / soma;
        db[b.i] = (db[b.i]! * cabe) / soma;
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// Roteamento
// ---------------------------------------------------------------------------------------------------------------------

type Lado = 'esquerda' | 'direita';

interface Membro {
  fio: FioRaia;
  /** Coluna vertical usada por cada ponta (nula quando as duas se resolvem na mesma faixa). */
  colA: Coluna | null;
  colB: Coluna | null;
  /** Faixa em que o fio atravessa o quadro quando as pontas estão em corredores opostos. */
  travessia: number | null;
  fa: number;
  fb: number;
  pinoA: Pino | null;
  pinoB: Pino | null;
}

interface Grupo {
  chave: string;
  membros: Membro[];
}

/** `livre`: o vão mais perto das pontas; `esquerda`/`direita`: o corredor do lado. */
type Coluna = 'livre' | Lado;

interface TrechoV {
  chave: string;
  coluna: Coluna;
  z0: number;
  z1: number;
  ordem: number;
  desejado: number;
  x: number;
  /** x do terminal lateral mais para dentro que esta coluna atende. */
  borne: number | null;
}

/** Roteia todos os fios. Puro: mesma entrada, mesma saída. */
export function rotearEmRaias(o: OpcoesRaias): ResultadoRaias {
  const faixas = faixasLivres(o);
  const meio = (o.xMin + o.xMax) / 2;
  const maiorDiametro = Math.max(1, ...o.fios.map((f) => f.diametro));
  const passoNominal = Math.min(8, maiorDiametro + o.folga);

  // Grupos: cada tronco é um grupo; os demais fios, um grupo cada.
  const grupos = new Map<string, Grupo>();
  for (const fio of o.fios) {
    const chave = fio.tronco !== undefined ? `t:${fio.tronco}` : `f:${fio.id}`;
    let g = grupos.get(chave);
    if (!g) { g = { chave, membros: [] }; grupos.set(chave, g); }
    g.membros.push({ fio, colA: null, colB: null, travessia: null, fa: faixaDaPonta(faixas, fio.a), fb: faixaDaPonta(faixas, fio.b), pinoA: null, pinoB: null });
  }

  // Vários condutores no mesmo terminal lateral saem em alturas vizinhas, dentro da altura do terminal.
  const usos = new Map<string, Array<[Membro, 'a' | 'b']>>();
  for (const g of grupos.values()) {
    for (const m of g.membros) {
      for (const k of ['a', 'b'] as const) {
        if (vertical(m.fio[k])) continue;
        const lista = usos.get(m.fio[k].terminal) ?? [];
        lista.push([m, k]);
        usos.set(m.fio[k].terminal, lista);
      }
    }
  }
  const passoLateral = new Map<string, number>();
  for (const [terminal, lista] of usos) {
    lista.forEach(([m, k], i) => {
      const p = m.fio[k];
      const passo = Math.min(passoNominal, (2 * p.meiaJanela) / lista.length);
      passoLateral.set(terminal, passo);
      m.fio = { ...m.fio, [k]: { ...p, z: p.z + (i - (lista.length - 1) / 2) * passo } };
    });
  }

  // Coluna de quem muda de faixa ou sai de terminal lateral.
  const listaGrupos = [...grupos.values()];
  for (const g of listaGrupos) {
    for (const m of g.membros) {
      const { a, b } = m.fio;
      if (vertical(a) && vertical(b) && m.fa === m.fb) continue;
      const ladoDe = (p: PontaRaia): Lado => (p.x < meio ? 'esquerda' : 'direita');
      const geral: Coluna = m.fio.lado ?? 'livre';
      // Terminal lateral usa o corredor do próprio lado; a outra ponta vai até ele, ou cruza por uma faixa livre.
      m.colA = !vertical(a) ? ladoDe(a) : !vertical(b) ? ladoDe(b) : geral;
      m.colB = !vertical(b) ? ladoDe(b) : m.colA;
      if (m.colA === m.colB) continue;
      let melhor = 0;
      let custo = Infinity;
      faixas.forEach((f, i) => {
        const z = (f.z0 + f.z1) / 2;
        const c = Math.abs(z - a.z) + Math.abs(z - b.z) + (f.z1 - f.z0 < 6 ? 1e4 : 0);
        if (c < custo) { custo = c; melhor = i; }
      });
      m.travessia = melhor;
    }
  }

  // Pinos, faixa por faixa. O terminal de origem de um tronco tem um pino só.
  const porFaixa: Pino[][] = faixas.map(() => []);
  const criarPino = (p: PontaRaia, faixa: number, outroX: number, chave: string): Pino => {
    const pino: Pino = { ponta: p, faixa, desejado: p.x, min: p.x - p.meiaJanela, max: p.x + p.meiaJanela, rumo: outroX - p.x, chave, x: p.x, passo: passoNominal };
    porFaixa[faixa]!.push(pino);
    return pino;
  };
  for (const g of listaGrupos) {
    let origem: Pino | null = null;
    for (const m of g.membros) {
      const rumoA = m.colA === 'esquerda' ? o.xMin : m.colA === 'direita' ? o.xMax : m.fio.b.x;
      const rumoB = m.colB === 'esquerda' ? o.xMin : m.colB === 'direita' ? o.xMax : m.fio.a.x;
      // Pontas na mesma faixa cujos terminais se enfrentam: um trecho vertical só, sem raia horizontal.
      const { a, b } = m.fio;
      if (g.membros.length === 1 && vertical(a) && vertical(b) && m.fa === m.fb) {
        const min = Math.max(a.x - a.meiaJanela, b.x - b.meiaJanela);
        const max = Math.min(a.x + a.meiaJanela, b.x + b.meiaJanela);
        if (min <= max) {
          const pino = criarPino(a, m.fa, b.x, `${m.fio.id}:reto`);
          Object.assign(pino, { desejado: Math.min(max, Math.max(min, (a.x + b.x) / 2)), min, max });
          m.pinoA = pino;
          m.pinoB = pino;
          continue;
        }
      }
      if (vertical(m.fio.a)) {
        if (g.membros.length > 1) {
          origem ??= criarPino(m.fio.a, m.fa, rumoA, `${g.chave}:a`);
          m.pinoA = origem;
        } else m.pinoA = criarPino(m.fio.a, m.fa, rumoA, `${m.fio.id}:a`);
      }
      if (vertical(m.fio.b)) m.pinoB = criarPino(m.fio.b, m.fb, rumoB, `${m.fio.id}:b`);
    }
  }
  for (const pinos of porFaixa) colocarPinos(pinos, passoNominal, o.xMin, o.xMax);

  // Colunas e raias horizontais dependem umas das outras (a coluna precisa saber até que altura vai, a raia até que x):
  // repete com as alturas já vistas até nenhum pino encostar numa coluna (assenta em duas ou três voltas).
  const vistas = new Map<string, [number, number]>();
  const alturasDaRaia = (g: Grupo, faixa: number): number[] => vistas.get(`${g.chave}|${faixa}`) ?? [(faixas[faixa]!.z0 + faixas[faixa]!.z1) / 2];
  const chaveDaColuna = (g: Grupo, c: Coluna): string => `${g.chave}|${c}`;
  const emPe = o.barras.filter((b) => b.z1 - b.z0 > b.x1 - b.x0);
  let verticais = new Map<string, TrechoV>();
  let trechos = new Map<string, TrechoH>();
  let passoColuna = passoNominal;
  let passoFaixa = faixas.map(() => passoNominal);
  const xDe = (g: Grupo, c: Coluna): number => verticais.get(chaveDaColuna(g, c))!.x;

  for (let volta = 0; volta < 5; volta++) {
    verticais = new Map<string, TrechoV>();
    const somas = new Map<string, { soma: number; n: number }>();
    for (const g of listaGrupos) {
      for (const m of g.membros) {
        for (const [col, p, pino, faixa] of [[m.colA, m.fio.a, m.pinoA, m.fa], [m.colB, m.fio.b, m.pinoB, m.fb]] as const) {
          if (col === null) continue;
          const chave = chaveDaColuna(g, col);
          let v = verticais.get(chave);
          if (!v) {
            v = { chave, coluna: col, z0: Infinity, z1: -Infinity, ordem: Number.MAX_SAFE_INTEGER, desejado: 0, x: 0, borne: null };
            verticais.set(chave, v);
          }
          const alturas = vertical(p) ? [...alturasDaRaia(g, faixa)] : [p.z];
          if (m.travessia !== null) alturas.push(...alturasDaRaia(g, m.travessia));
          if (!vertical(p)) v.borne = v.borne === null ? p.x : col === 'esquerda' ? Math.max(v.borne, p.x) : Math.min(v.borne, p.x);
          v.z0 = Math.min(v.z0, ...alturas);
          v.z1 = Math.max(v.z1, ...alturas);
          v.ordem = Math.min(v.ordem, m.fio.ordem ?? Number.MAX_SAFE_INTEGER);
          const s = somas.get(chave) ?? { soma: 0, n: 0 };
          s.soma += pino?.x ?? p.x;
          s.n += 1;
          somas.set(chave, s);
        }
      }
    }
    for (const v of verticais.values()) {
      const s = somas.get(v.chave)!;
      v.desejado = s.soma / s.n;
    }
    // Altura que cada pino ocupa: do terminal à sua raia (na primeira volta, só o toco junto ao terminal).
    const pinosColocados: Array<{ x: number; z0: number; z1: number }> = [];
    for (const g of listaGrupos) {
      for (const m of g.membros) {
        const reto = m.pinoA !== null && m.pinoA === m.pinoB;
        for (const [pino, p, faixa] of [[m.pinoA, m.fio.a, m.fa], [m.pinoB, m.fio.b, m.fb]] as const) {
          if (!pino) continue;
          const outra = reto ? (p === m.fio.a ? m.fio.b.z : m.fio.a.z)
            : p.sentido === 'cima' ? Math.max(p.z + 6, ...(vistas.get(`${g.chave}|${faixa}`) ?? [])) : Math.min(p.z - 6, ...(vistas.get(`${g.chave}|${faixa}`) ?? []));
          pinosColocados.push({ x: pino.x, z0: Math.min(p.z, outra), z1: Math.max(p.z, outra) });
        }
      }
    }
    const lista = [...verticais.values()].sort((a, b) =>
      (a.coluna === 'livre' ? 0 : 1) - (b.coluna === 'livre' ? 0 : 1) || a.ordem - b.ordem || (a.z1 - a.z0) - (b.z1 - b.z0) || b.z1 - a.z1 || a.chave.localeCompare(b.chave));
    // As colunas saem de uma grade ancorada na borda (sem sobras de meio passo), todas com o mesmo passo.
    const colocarColunas = (passo: number, forcar: boolean): boolean => {
      const postos: Array<{ x: number; z0: number; z1: number }> = [];
      const n = Math.floor((o.xMax - o.xMin) / passo + 1e-6);
      const grade = Array.from({ length: n + 1 }, (_, k) => (k * passo <= (o.xMax - o.xMin) / 2 ? o.xMin + k * passo : o.xMax - (n - k) * passo));
      for (const v of lista) {
        const noCaminho = o.modulos.filter((m) => m.z0 < v.z1 - 1e-6 && m.z1 > v.z0 + 1e-6);
        // Faixas de x proibidas para esta coluna (módulo, barra em pé, outra coluna ou pino na mesma altura), unidas.
      const proibido: Array<[number, number]> = noCaminho.map((m) => [m.x0 - passo * 0.5, m.x1 + passo * 0.5]);
      for (const b of emPe) if (sobrepoem(v.z0, v.z1, b.z0, b.z1, 0)) proibido.push([b.x0 - passo / 2, b.x1 + passo / 2]);
      for (const lista of [postos, pinosColocados]) {
        for (const q of lista) if (sobrepoem(v.z0, v.z1, q.z0, q.z1, passo / 2)) proibido.push([q.x - passo + 1e-6, q.x + passo - 1e-6]);
      }
      const unido = unir(proibido);
      let achou: number | null = null;
      if (v.coluna === 'livre') {
        let dir = primeiroAcima(grade, v.desejado);
        let esq = dir - 1;
        while (achou === null && (esq >= 0 || dir < grade.length)) {
          const paraDireita = esq < 0 || (dir < grade.length && grade[dir]! - v.desejado < v.desejado - grade[esq]!);
          const x = paraDireita ? grade[dir++]! : grade[esq--]!;
          if (!dentro(unido, x)) achou = x;
        }
      } else {
        // Corredor do lado: do módulo mais saliente para a parede.
        const sinal = v.coluna === 'esquerda' ? -1 : 1;
        // Sem módulo na altura, a coluna fica junto do borne que ela atende, não no meio do quadro.
        let borda = v.borne === null ? meio : v.borne - sinal * 3 * passo;
        for (const m of noCaminho) borda = sinal < 0 ? Math.min(borda, m.x0) : Math.max(borda, m.x1);
        for (let k = sinal < 0 ? grade.length - 1 : 0; k >= 0 && k < grade.length; k += sinal) {
          if ((grade[k]! - borda) * sinal > 0 && !dentro(unido, grade[k]!)) { achou = grade[k]!; break; }
        }
      }
      if (achou === null && !forcar) return false;
        v.x = achou ?? (v.coluna === 'direita' ? o.xMax : o.xMin);
        postos.push({ x: v.x, z0: v.z0, z1: v.z1 });
      }
      return true;
    };
    passoColuna = passoNominal;
    if (lista.length > 0) {
      passoColuna = maiorPassoQueCabe(passoNominal, (passo) => (colocarColunas(passo, false) ? true : null)).passo;
      colocarColunas(passoColuna, true);
    }

    // Trechos horizontais fixos: saídas de terminal lateral (ficam na altura do próprio terminal).
    const fixos: Array<{ x0: number; x1: number; z: number }> = [];
    for (const g of listaGrupos) {
      for (const m of g.membros) {
        for (const [p, col] of [[m.fio.a, m.colA], [m.fio.b, m.colB]] as const) {
          if (vertical(p) || col === null) continue;
          const x = xDe(g, col);
          fixos.push({ x0: Math.min(x, p.x), x1: Math.max(x, p.x), z: p.z });
        }
      }
    }

    // Trechos horizontais por grupo e faixa: união das extensões e das restrições dos membros.
    trechos = new Map<string, TrechoH>();
    const tocar = (g: Grupo, faixa: number, xs: readonly number[], pontas: readonly PontaRaia[], ordem: number): void => {
      const chave = `${g.chave}|${faixa}`;
      let t = trechos.get(chave);
      if (!t) {
        t = { faixa, x0: Infinity, x1: -Infinity, acima: -Infinity, abaixo: Infinity, classe: 2, ordem, chave, z: 0 };
        trechos.set(chave, t);
      }
      for (const x of xs) { t.x0 = Math.min(t.x0, x); t.x1 = Math.max(t.x1, x); }
      for (const p of pontas) {
        if (p.sentido === 'cima') t.acima = Math.max(t.acima, p.z);
        else if (p.sentido === 'baixo') t.abaixo = Math.min(t.abaixo, p.z);
      }
      t.ordem = Math.min(t.ordem, ordem);
    };
    for (const g of listaGrupos) {
      for (const m of g.membros) {
        const ordem = m.fio.ordem ?? Number.MAX_SAFE_INTEGER;
        const va = vertical(m.fio.a);
        const vb = vertical(m.fio.b);
        if (m.pinoA && m.pinoA === m.pinoB) continue;
        if (va && vb && m.fa === m.fb) tocar(g, m.fa, [m.pinoA!.x, m.pinoB!.x], [m.fio.a, m.fio.b], ordem);
        else {
          if (va) tocar(g, m.fa, [m.pinoA!.x, xDe(g, m.colA!)], [m.fio.a], ordem);
          if (vb) tocar(g, m.fb, [m.pinoB!.x, xDe(g, m.colB!)], [m.fio.b], ordem);
          if (m.travessia !== null) tocar(g, m.travessia, [xDe(g, m.colA!), xDe(g, m.colB!)], [], ordem);
        }
      }
    }
    for (const t of trechos.values()) {
      // Só o sentido dos pinos decide de que lado da faixa a raia fica.
      t.classe = t.abaixo < Infinity && t.acima === -Infinity ? 0 : t.acima > -Infinity && t.abaixo === Infinity ? 1 : 2;
    }
    passoFaixa = faixas.map(() => passoNominal);
    faixas.forEach((faixa, i) => {
      const daFaixa = [...trechos.values()].filter((t) => t.faixa === i);
      if (daFaixa.length === 0) return;
      let passo = passoNominal;
      const naFaixa = fixos.filter((f) => f.z > faixa.z0 - passoNominal && f.z < faixa.z1 + passoNominal);
      const achado = maiorPassoQueCabe(passo, (p) => distribuirFaixa(daFaixa, faixa, o.barras, naFaixa, p));
      passo = achado.passo;
      const zs = achado.valor;
      passoFaixa[i] = passo;
      // Faixa sem altura para qualquer raia (módulo colado na parede): o trecho corre rente ao próprio terminal.
      daFaixa.forEach((t, k) => { t.z = zs ? zs[k]! : t.abaixo < Infinity ? t.abaixo - 1 : t.acima > -Infinity ? t.acima + 1 : (faixa.z0 + faixa.z1) / 2; });
    });
    for (const [chave, t] of trechos) {
      const [min, max] = vistas.get(chave) ?? [t.z, t.z];
      vistas.set(chave, [Math.min(min, t.z), Math.max(max, t.z)]);
    }
    // Altura que cada coluna ocupa de fato com as raias desta volta (a estimativa de antes pode ter ficado curta).
    const reais = new Map<string, [number, number]>();
    for (const g of listaGrupos) {
      for (const m of g.membros) {
        for (const [col, p, faixa] of [[m.colA, m.fio.a, m.fa], [m.colB, m.fio.b, m.fb]] as const) {
          if (col === null) continue;
          const chave = chaveDaColuna(g, col);
          const zs = [vertical(p) ? trechos.get(`${g.chave}|${faixa}`)?.z ?? p.z : p.z];
          if (m.travessia !== null) zs.push(trechos.get(`${g.chave}|${m.travessia}`)?.z ?? p.z);
          const [min, max] = reais.get(chave) ?? [Infinity, -Infinity];
          reais.set(chave, [Math.min(min, ...zs), Math.max(max, ...zs)]);
        }
      }
    }
    const encosta = listaGrupos.some((g) => g.membros.some((m) => ([[m.pinoA, m.fio.a, m.fa], [m.pinoB, m.fio.b, m.fb]] as const).some(([pino, p, faixa]) => {
      const t = trechos.get(`${g.chave}|${faixa}`);
      if (!pino || !t || m.pinoA === m.pinoB) return false;
      return [...verticais.values()].some((v) => {
        if (v.chave.startsWith(`${g.chave}|`) || Math.abs(v.x - pino.x) >= passoColuna - 1e-6) return false;
        const [z0, z1] = reais.get(v.chave) ?? [v.z0, v.z1];
        return sobrepoem(z0, z1, Math.min(p.z, t.z), Math.max(p.z, t.z), 0);
      });
    })));
    if (volta > 0 && !encosta) break;
  }
  const zDe = (g: Grupo, faixa: number): number => trechos.get(`${g.chave}|${faixa}`)!.z;

  // Caminhos e espessuras desenhadas: cada trecho afina só onde as próprias raias ficam juntas.
  const caminhos = new Map<string, Array<[number, number]>>();
  const espessuras = new Map<string, number[]>();
  for (const g of listaGrupos) {
    for (const m of g.membros) {
      const { a, b } = m.fio;
      const pts: Array<[number, number]> = [];
      const larguras: number[] = [];
      /** Leva o caminho até (x, z) por um trecho cujas vizinhas distam `passo`. */
      const ir = (x: number, z: number, passo = passoNominal): void => {
        const u = pts[pts.length - 1];
        if (u && Math.abs(u[0] - x) <= 1e-6 && Math.abs(u[1] - z) <= 1e-6) return;
        if (u) larguras.push(Math.min(m.fio.diametro, Math.max(passo * 0.6, passo - o.folga)));
        pts.push([x, z]);
      };
      const va = vertical(a);
      const vb = vertical(b);
      if (m.pinoA && m.pinoA === m.pinoB) {
        ir(m.pinoA.x, a.z);
        ir(m.pinoA.x, b.z, m.pinoA.passo);
      } else if (va && vb && m.fa === m.fb) {
        const z = zDe(g, m.fa);
        ir(m.pinoA!.x, a.z);
        ir(m.pinoA!.x, z, m.pinoA!.passo);
        ir(m.pinoB!.x, z, passoFaixa[m.fa]!);
        ir(m.pinoB!.x, b.z, m.pinoB!.passo);
      } else {
        const xA = xDe(g, m.colA!);
        const xB = xDe(g, m.colB!);
        if (va) {
          const z = zDe(g, m.fa);
          ir(m.pinoA!.x, a.z);
          ir(m.pinoA!.x, z, m.pinoA!.passo);
          ir(xA, z, passoFaixa[m.fa]!);
        } else {
          ir(a.x, a.z);
          ir(xA, a.z, passoLateral.get(a.terminal));
        }
        if (m.travessia !== null) {
          const z = zDe(g, m.travessia);
          ir(xA, z, passoColuna);
          ir(xB, z, passoFaixa[m.travessia]!);
        }
        if (vb) {
          const z = zDe(g, m.fb);
          ir(xB, z, passoColuna);
          ir(m.pinoB!.x, z, passoFaixa[m.fb]!);
          ir(m.pinoB!.x, b.z, m.pinoB!.passo);
        } else {
          ir(xB, b.z, passoColuna);
          ir(b.x, b.z, passoLateral.get(b.terminal));
        }
      }
      caminhos.set(m.fio.id, pts);
      espessuras.set(m.fio.id, larguras);
    }
  }
  afinarVizinhos(caminhos, espessuras, o.folga);
  const diametros = new Map(o.fios.map((f) => [f.id, Math.min(f.diametro, ...(espessuras.get(f.id) ?? []))] as const));
  return { caminhos, diametros, espessuras, faixas };
}
