import {
  RETO_NA_PONTA_MM,
  vertical,
  pinosDosTerminais,
  inflar,
  dentro,
  dist,
  ajustar,
  acomodacao,
  arredondar,
  menorEmEsquadro,
} from './quadroFiacaoCurvasGeometria.ts';
import { fileirasDe, type Entrada, type Trecho, ordenarFeixe } from './quadroFiacaoCurvasFeixe.ts';

export { espalhar, comprimentoDe, amostrar, menorEmEsquadro } from './quadroFiacaoCurvasGeometria.ts';

/*
 * Traçado dos condutores do quadro visto de frente (ficha quadro-medidas-rotas), como num quadro montado por
 * eletricista: cada fio sai reto do borne para o vão horizontal ao lado da fileira, anda em feixe paralelo por ele,
 * muda de fileira pelas laterais e desce ou sobe reto até o outro borne, com curvas em arco de raio proporcional à
 * bitola. Diagonal só quando as duas saídas ficam quase alinhadas. A ordem dentro de cada feixe é a que menos cruza.
 * Só cálculo plano (x, z em mm), puro e determinístico.
 */

export interface RetanguloCurva {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Sentido em que o condutor deixa o terminal. */
export type SentidoPino = 'cima' | 'baixo' | 'esquerda' | 'direita';

export interface PontaCurva {
  /** Identidade do terminal: dois fios no mesmo terminal recebem pinos vizinhos. */
  terminal: string;
  x: number;
  z: number;
  sentido: SentidoPino;
  /** Quanto o pino pode se afastar do centro do terminal. */
  meiaJanela: number;
}

export interface FioCurva {
  id: string;
  a: PontaCurva;
  b: PontaCurva;
  diametro: number;
  ordem?: number;
  /** Fios do mesmo tronco (pente) saem juntos do terminal `a`: é o mesmo condutor físico. */
  tronco?: string;
  /** Corredor lateral fixado pela pessoa. */
  lado?: 'esquerda' | 'direita';
}

export interface OpcoesCurvas {
  /** Limites internos úteis. */
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  /** Módulos já com a margem de afastamento: nenhum condutor passa por dentro. */
  modulos: readonly RetanguloCurva[];
  /** Barras: dá para cruzar pela frente, não para correr por cima. */
  barras: readonly RetanguloCurva[];
  fios: readonly FioCurva[];
  folga: number;
}

export type Ponto2 = [number, number];

export interface TracadoDoFio {
  /** Do terminal `a` ao terminal `b`: retas entre pontos distantes e arcos amostrados nas curvas. */
  pontos: Ponto2[];
  /** Menor raio de curva usado (mm); 0 quando o condutor é reto. */
  raioMinimoMm: number;
  /** Menor comprimento possível saindo reto dos dois bornes e contornando os módulos (mm). */
  diretoMm: number;
}

/** Raio de curva mínimo de um condutor, em diâmetros externos. */
export const RAIO_MINIMO_EM_DIAMETROS = 1.5;
/** Raio do condutor mais interno de um feixe, onde há espaço; os de fora acompanham em arcos paralelos. */
const RAIO_DO_FEIXE_MM = 10;
/** Num vão lotado o passo do feixe encolhe no máximo até esta fração (a profundidade separa). */
const APERTO_MINIMO = 0.3;
/** Abaixo desta fração do passo cheio a lateral usa também o lugar na frente da barra em pé. */
const APERTO_DA_RESERVA = 0.45;

/** Traça todos os fios. Puro: a mesma entrada devolve sempre o mesmo desenho. */
export function tracarCurvas(o: OpcoesCurvas): Map<string, TracadoDoFio> {
  const fileiras = fileirasDe(o.modulos);
  const pinos = pinosDosTerminais(o.fios);
  const esquerda = fileiras.length > 0 ? Math.min(...fileiras.map((r) => r.x0)) : (o.xMin + o.xMax) / 2;
  const direita = fileiras.length > 0 ? Math.max(...fileiras.map((r) => r.x1)) : (o.xMin + o.xMax) / 2;
  const meioX = (o.xMin + o.xMax) / 2;

  // Vãos horizontais de cima para baixo e as duas laterais (as barras em pé encurtam a lateral).
  const vaos: Array<[number, number]> = [];
  for (let i = 0; i <= fileiras.length; i++) {
    const alto = i === 0 ? o.zMax : fileiras[i - 1]!.z0;
    const baixo = i === fileiras.length ? o.zMin : fileiras[i]!.z1;
    vaos.push([Math.min(baixo, alto), alto]);
  }
  const deitadas = o.barras.filter((r) => r.x1 - r.x0 >= r.z1 - r.z0);
  for (const r of deitadas) {
    if (fileiras.length === 0) break;
    if (r.z0 > fileiras[0]!.z1) vaos[0]![1] = Math.min(vaos[0]![1], Math.max(vaos[0]![0] + 8, r.z0));
    const ultima = fileiras[fileiras.length - 1]!;
    if (r.z1 < ultima.z0) vaos[fileiras.length]![0] = Math.max(vaos[fileiras.length]![0], Math.min(vaos[fileiras.length]![1] - 8, r.z1));
  }
  const laterais: Array<[number, number]> = [[o.xMin, esquerda], [direita, o.xMax]];
  const semBarraEmPe = deitadas.length === o.barras.length;
  for (const r of o.barras) {
    if (r.x1 - r.x0 >= r.z1 - r.z0) continue;
    if (r.x1 <= esquerda) laterais[0]![0] = Math.max(laterais[0]![0], Math.min(r.x1, esquerda - 8));
    if (r.x0 >= direita) laterais[1]![1] = Math.min(laterais[1]![1], Math.max(r.x0, direita + 8));
  }

  const prenderX = (x: number): number => Math.min(o.xMax, Math.max(o.xMin, x));
  const prenderZ = (z: number): number => Math.min(o.zMax, Math.max(o.zMin, z));
  const fileiraDe = (p: Ponto2): number => fileiras.findIndex((r) => p[1] > r.z0 - 3 && p[1] < r.z1 + 3 && p[0] > r.x0 - 3 && p[0] < r.x1 + 3);
  const entradaDe = (ponta: PontaCurva, p: Ponto2, outro: Ponto2): Entrada => {
    const s = ponta.sentido;
    const f = fileiraDe(p);
    if (f >= 0) {
      const r = fileiras[f]!;
      const paraCima = vertical(s) ? s === 'cima' : p[1] > (r.z0 + r.z1) / 2;
      return { p, vao: paraCima ? f : f + 1, lado: p[0] < meioX ? 0 : 1 };
    }
    if (!vertical(s)) return { p, vao: -1, lado: s === 'direita' ? 0 : 1 };
    // Boca ou barra deitada: o vão do lado para onde a ponta sai (ou o da outra ponta, se a barra permite os dois).
    let z = p[1] + (s === 'cima' ? 6 : -6);
    if (Math.abs(outro[1] - p[1]) < 1) z = p[1];
    let melhor = 0;
    let menor = Infinity;
    vaos.forEach(([a, b], i) => {
      const d = z < a ? a - z : z > b ? z - b : 0;
      if (d < menor - 1e-6) { menor = d; melhor = i; }
    });
    return { p, vao: melhor, lado: p[0] < meioX ? 0 : 1 };
  };

  /** Plano de um fio: a ordem dos feixes que percorre. */
  interface Plano {
    fio: FioCurva;
    d: number;
    raio: number;
    de: Entrada;
    para: Entrada;
    /** Vãos e lateral usados. */
    v1: number;
    v2: number;
    lado: 0 | 1 | -1;
    zA?: number;
    zB?: number;
    xL?: number;
    /** Faixa externa usada (índice do vão extra) ou −1. */
    fora: number;
    cotovelo?: Ponto2;
  }

  // Faixas externas: entre as bocas e as barras deitadas, além da primeira e da última fileira. Um fio com as duas
  // pontas ali não precisa subir ao vão: segue direto pela faixa.
  const teto = fileiras.length > 0 ? fileiras[0]!.z1 : Infinity;
  const piso = fileiras.length > 0 ? fileiras[fileiras.length - 1]!.z0 : -Infinity;
  const externa = (a: Ponto2, b: Ponto2, fio: FioCurva): number => {
    if (!vertical(fio.a.sentido) || !vertical(fio.b.sentido) || Math.abs(a[1] - b[1]) < 8) return -1;
    if (a[1] > teto && b[1] > teto) return vaos.length;
    return a[1] < piso && b[1] < piso ? vaos.length + 1 : -1;
  };

  const emL = (p: Ponto2, ponta: PontaCurva, q: Ponto2, outra: PontaCurva): Ponto2 | undefined => {
    if (!vertical(ponta.sentido) || vertical(outra.sentido)) return undefined;
    const fora = (p[0] >= direita && q[0] >= direita - 1) || (p[0] <= esquerda && q[0] <= esquerda + 1);
    const adiante = ponta.sentido === 'cima' ? q[1] - p[1] : p[1] - q[1];
    return fora && adiante > 8 && Math.abs(q[0] - p[0]) > 8 ? [p[0], q[1]] : undefined;
  };

  const carga = [0, 0];
  const nominal = [Math.max(o.xMin, esquerda - 12), Math.min(o.xMax, direita + 12)];
  const planos: Plano[] = o.fios.map((fio) => {
    const reg = pinos.get(fio.id)!;
    const de = entradaDe(fio.a, reg.a, reg.b);
    const para = entradaDe(fio.b, reg.b, reg.a);
    const d = Math.max(0.5, fio.diametro);
    const fora = externa(reg.a, reg.b, fio);
    if (fora >= 0) return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1: fora, v2: fora, lado: -1, fora };
    // Ponta em pé que já está do mesmo lado de fora que o borne deitado: um canto só, sem dar a volta.
    const cotovelo = emL(reg.a, fio.a, reg.b, fio.b) ?? emL(reg.b, fio.b, reg.a, fio.a);
    if (cotovelo) return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1: -1, v2: -1, lado: -1, fora: -1, cotovelo };
    let lado: 0 | 1 | -1 = -1;
    let v1 = de.vao;
    let v2 = para.vao;
    if (de.vao >= 0 && para.vao >= 0) {
      if (de.vao !== para.vao) {
        const custo = (s: 0 | 1): number => Math.abs(de.p[0] - nominal[s]!) + Math.abs(para.p[0] - nominal[s]!) + carga[s]! * 5;
        lado = fio.lado ? (fio.lado === 'esquerda' ? 0 : 1) : custo(0) <= custo(1) ? 0 : 1;
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (de.lado === para.lado) lado = de.lado;
      else {
        // De uma lateral à outra: pelo vão mais perto do meio do caminho.
        const z = (de.p[1] + para.p[1]) / 2;
        let melhor = 0;
        let menor = Infinity;
        vaos.forEach(([a, b], i) => {
          const q = Math.abs((a + b) / 2 - z);
          if (q < menor) { menor = q; melhor = i; }
        });
        v1 = melhor;
        v2 = melhor;
      }
    } else lado = de.vao < 0 ? de.lado : para.lado;
    if (lado >= 0) carga[lado as 0 | 1]! += 1;
    return { fio, d, raio: RAIO_MINIMO_EM_DIAMETROS * d, de, para, v1, v2, lado, fora: -1 };
  });

  // Trechos de cada feixe.
  const emVao: Trecho[][] = [...vaos.map(() => [] as Trecho[]), [], []];
  const emLado: Trecho[][] = [[], []];
  interface Ref { a?: Trecho; b?: Trecho; l?: Trecho }
  const refs: Ref[] = planos.map(() => ({}));
  const grupoDe = (f: Plano, sufixo: string): string => (f.fio.tronco !== undefined ? `t:${f.fio.tronco}:${sufixo}` : `${f.fio.id}:${sufixo}`);
  const novo = (i: number, sufixo: string, pontas: Array<[number, number]>, d: number): Trecho => ({
    fio: i, grupo: grupoDe(planos[i]!, sufixo), a: Math.min(...pontas.map((q) => q[0])), b: Math.max(...pontas.map((q) => q[0])), saidas: pontas, d,
  });
  planos.forEach((f, i) => {
    const { de, para } = f;
    const xLado = (s: number): number => nominal[s]!;
    // Sentido da saída de um vão: para o borne (em z) ou para a lateral por onde continua.
    const paraBorne = (vao: number, e: Entrada): number => (e.p[1] >= (vaos[vao]![0] + vaos[vao]![1]) / 2 ? 1 : -1);
    const paraVao = (vao: number, z: number): number => (z >= (vaos[vao]![0] + vaos[vao]![1]) / 2 ? 1 : -1);
    const zVao = (vao: number): number => (vaos[vao]![0] + vaos[vao]![1]) / 2;
    const dentroDaLateral = (s: number): number => (s === 0 ? 1 : -1);
    const paraLateral = (e: Entrada, s: number): number => (e.p[0] < (laterais[s]![0] + laterais[s]![1]) / 2 ? -1 : 1);
    if (f.cotovelo) return;
    if (f.fora >= 0) {
      const [baixo, alto] = de.p[1] < para.p[1] ? [de, para] : [para, de];
      const t = novo(i, 'e', [[baixo.p[0], -1], [alto.p[0], 1]], f.d);
      emVao[f.fora]!.push(t);
      refs[i]!.a = t;
    } else if (de.vao >= 0 && para.vao >= 0) {
      if (f.lado < 0) {
        const t = novo(i, `h${f.v1}`, [[de.p[0], paraBorne(f.v1, de)], [para.p[0], paraBorne(f.v1, para)]], f.d);
        emVao[f.v1]!.push(t);
        refs[i]!.a = t;
      } else {
        const s = f.lado;
        const t1 = novo(i, `h${f.v1}`, [[de.p[0], paraBorne(f.v1, de)], [xLado(s), paraVao(f.v1, zVao(f.v2))]], f.d);
        const t2 = novo(i, `h${f.v2}`, [[para.p[0], paraBorne(f.v2, para)], [xLado(s), paraVao(f.v2, zVao(f.v1))]], f.d);
        const l = novo(i, `l${s}`, [[zVao(f.v1), dentroDaLateral(s)], [zVao(f.v2), dentroDaLateral(s)]], f.d);
        emVao[f.v1]!.push(t1);
        emVao[f.v2]!.push(t2);
        emLado[s]!.push(l);
        refs[i] = { a: t1, b: t2, l };
        // Com barra em pé a lateral já é apertada e a ordem só por cruzamentos é a que não os empurra para cima dela.
        if (semBarraEmPe && fileiraDe(de.p) >= 0 && fileiraDe(para.p) >= 0) {
          l.junto = true;
          if (fileiras.length === 1 && f.v1 === 0) t1.junto = true;
          if (fileiras.length === 1 && f.v2 === 0) t2.junto = true;
        }
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (f.lado >= 0) {
        const s = f.lado;
        const l = novo(i, `l${s}`, [[de.p[1], paraLateral(de, s)], [para.p[1], paraLateral(para, s)]], f.d);
        emLado[s]!.push(l);
        refs[i]!.l = l;
      } else {
        const t = novo(i, `h${f.v1}`, [[xLado(de.lado), paraVao(f.v1, de.p[1])], [xLado(para.lado), paraVao(f.v1, para.p[1])]], f.d);
        const l1 = novo(i, `l${de.lado}`, [[de.p[1], paraLateral(de, de.lado)], [zVao(f.v1), dentroDaLateral(de.lado)]], f.d);
        const l2 = novo(i, `l${para.lado}`, [[para.p[1], paraLateral(para, para.lado)], [zVao(f.v1), dentroDaLateral(para.lado)]], f.d);
        emVao[f.v1]!.push(t);
        emLado[de.lado]!.push(l1);
        emLado[para.lado]!.push(l2);
        refs[i] = { a: t, l: l1, b: l2 };
      }
    } else {
      const noVao = de.vao >= 0 ? de : para;
      const noLado = de.vao >= 0 ? para : de;
      const s = f.lado as 0 | 1;
      const t = novo(i, `h${noVao.vao}`, [[noVao.p[0], paraBorne(noVao.vao, noVao)], [xLado(s), paraVao(noVao.vao, noLado.p[1])]], f.d);
      const l = novo(i, `l${s}`, [[zVao(noVao.vao), dentroDaLateral(s)], [noLado.p[1], paraLateral(noLado, s)]], f.d);
      emVao[noVao.vao]!.push(t);
      emLado[s]!.push(l);
      refs[i] = { a: t, l };
    }
  });

  // Lugar de cada trecho: o feixe encosta na fileira (curvas baixas) e encolhe o passo quando o vão é estreito.
  const folgaDaFileira = (d: number): number => d * RAIO_MINIMO_EM_DIAMETROS + RETO_NA_PONTA_MM + 1;
  const maiorD = Math.max(1, ...planos.map((f) => f.d));
  const margem = folgaDaFileira(Math.min(4.5, maiorD));
  const coordenada = new Map<Trecho, number>();
  const nivel = new Map<Trecho, number>();
  const assentar = (trechos: Trecho[], dada: [number, number], encosto: 'baixo' | 'alto' | 'meio', lateral = false, reserva?: [number, number], rente = false): void => {
    if (trechos.length === 0) return;
    const { lugar, largura } = ordenarFeixe(trechos, encosto !== 'alto', lateral || rente ? (encosto === 'alto' ? 'alto' : 'baixo') : undefined);
    // Lateral lotada (caixa menor que o padrão): o feixe passa também na frente da barra em pé, mais fundo ou mais raso.
    const faixa = reserva && largura * APERTO_DA_RESERVA > dada[1] - dada[0] ? reserva : dada;
    const livre = faixa[1] - faixa[0];
    // Nas laterais nada sobe rente à fileira: o feixe pode encostar mais.
    const m = Math.min(lateral ? maiorD / 2 + 1.5 : margem, Math.max(2, livre / 3));
    const util = Math.max(1, livre - (encosto === 'meio' ? 2 * m : m + 2));
    const k = largura > util ? Math.max(APERTO_MINIMO, util / largura) : 1;
    let total = largura * k;
    let inicio = encosto === 'baixo' ? faixa[0] + m : encosto === 'alto' ? faixa[1] - m - total : (faixa[0] + faixa[1] - total) / 2;
    // Não cabe nem apertado: reparte o vão inteiro, sem amontoar ninguém na borda (a profundidade separa).
    let aperto = k;
    if (inicio < faixa[0] || inicio + total > faixa[1]) {
      total = Math.min(total, Math.max(0, livre - 1));
      aperto = largura > 0 ? total / largura : 0;
      inicio = Math.min(faixa[1] - total - 0.5, Math.max(faixa[0] + 0.5, inicio));
    }
    for (const t of trechos) {
      const u = lugar.get(t)! * aperto;
      coordenada.set(t, Math.min(faixa[1], Math.max(faixa[0], inicio + u)));
      // Quanto mais por fora do encosto, maior o arco (curvas paralelas).
      nivel.set(t, encosto === 'alto' ? total - u : u);
    }
  };
  for (const k of [vaos.length, vaos.length + 1]) {
    const usados = emVao[k]!;
    if (usados.length === 0) continue;
    const zs = usados.map((t) => [planos[t.fio]!.de.p[1], planos[t.fio]!.para.p[1]] as const);
    // A faixa comum a todos vai da ponta de baixo mais alta à ponta de cima mais baixa.
    const lo = Math.max(...zs.map(([a, b]) => Math.min(a, b)));
    const hi = Math.min(...zs.map(([a, b]) => Math.max(a, b)));
    assentar(usados, lo < hi ? [lo, hi] : [hi, lo], 'meio');
  }
  vaos.forEach((faixa, i) => assentar(emVao[i]!, faixa, fileiras.length === 0 ? 'meio' : i === 0 ? 'baixo' : i === vaos.length - 1 ? 'alto' : 'meio', false, undefined, i === 0 && fileiras.length === 1));
  assentar(emLado[0]!, laterais[0]!, 'alto', true, [o.xMin, esquerda]);
  assentar(emLado[1]!, laterais[1]!, 'baixo', true, [direita, o.xMax]);

  const inflados = (d: number, pontas: Ponto2[]): RetanguloCurva[] => fileiras.map((r) => inflar(r, d / 2 + 0.3)).filter((r) => !pontas.some((p) => dentro(r, p[0], p[1])));

  const out = new Map<string, TracadoDoFio>();
  planos.forEach((f, i) => {
    const { de, para } = f;
    const ref = refs[i]!;
    // A raia de cada fio guarda das pontas dele o trecho reto e o raio mínimo.
    const folga = f.raio + RETO_NA_PONTA_MM + 0.3;
    const h = (t: Trecho, vao: number): number => {
      let z = prenderZ(coordenada.get(t)!);
      for (const e of [de, para]) {
        // Só a ponta que sai deste vão: a outra pode estar no mesmo x, em outro vão.
        if (e.vao !== vao || e.p[0] < t.a - 0.5 || e.p[0] > t.b + 0.5 || !t.saidas.some(([u]) => Math.abs(u - e.p[0]) < 0.5)) continue;
        // A ponta de cima desce até a raia; a de baixo sobe.
        const [lo, hi] = vaos[e.vao]!;
        const acima = f.fora >= 0 ? e.p[1] >= Math.max(de.p[1], para.p[1]) : e.p[1] >= (lo + hi) / 2;
        if (acima) z = Math.min(z, e.p[1] - folga);
        else z = Math.max(z, e.p[1] + folga);
      }
      return prenderZ(z);
    };
    const v = (t: Trecho): number => {
      let x = prenderX(coordenada.get(t)!);
      for (const e of [de, para]) {
        const afastado = Math.abs(x - e.p[0]);
        if (e.vao >= 0 || afastado >= 2 * folga) continue;
        // Afasta do borne sem juntar as raias: quem estava mais longe continua mais longe.
        x = e.p[0] + (x >= e.p[0] ? 1 : -1) * (folga + afastado / 2);
      }
      return prenderX(x);
    };
    const niveis: Array<{ p: Ponto2; n: number }> = [];
    const canto = (x: number, z: number, ...t: Trecho[]): Ponto2 => {
      const p: Ponto2 = [x, z];
      niveis.push({ p, n: Math.min(...t.map((q) => nivel.get(q) ?? 0)) });
      return p;
    };
    let meio: Ponto2[];
    if (f.cotovelo) meio = [f.cotovelo];
    else if (f.fora >= 0) {
      const lo = Math.min(de.p[1], para.p[1]);
      const hi = Math.max(de.p[1], para.p[1]);
      const reto = Math.min((hi - lo) / 2, f.raio + RETO_NA_PONTA_MM);
      const z = Math.min(hi - reto, Math.max(lo + reto, coordenada.get(ref.a!)!));
      meio = [canto(de.p[0], z, ref.a!), canto(para.p[0], z, ref.a!)];
    } else if (de.vao >= 0 && para.vao >= 0) {
      if (f.lado < 0) meio = [canto(de.p[0], h(ref.a!, f.v1), ref.a!), canto(para.p[0], h(ref.a!, f.v1), ref.a!)];
      else {
        const x = v(ref.l!);
        const za = h(ref.a!, f.v1);
        const zb = h(ref.b!, f.v2);
        meio = [canto(de.p[0], za, ref.a!), canto(x, za, ref.a!, ref.l!), canto(x, zb, ref.b!, ref.l!), canto(para.p[0], zb, ref.b!)];
      }
    } else if (de.vao < 0 && para.vao < 0) {
      if (f.lado >= 0) {
        const x = v(ref.l!);
        meio = [canto(x, de.p[1], ref.l!), canto(x, para.p[1], ref.l!)];
      } else {
        const x1 = v(ref.l!);
        const x2 = v(ref.b!);
        const z = h(ref.a!, f.v1);
        meio = [canto(x1, de.p[1], ref.l!), canto(x1, z, ref.l!, ref.a!), canto(x2, z, ref.b!, ref.a!), canto(x2, para.p[1], ref.b!)];
      }
    } else {
      const noVao = de.vao >= 0 ? de : para;
      const noLado = de.vao >= 0 ? para : de;
      const x = v(ref.l!);
      const z = h(ref.a!, noVao.vao);
      meio = [canto(noVao.p[0], z, ref.a!), canto(x, z, ref.a!, ref.l!), canto(x, noLado.p[1], ref.l!)];
      if (de.vao < 0) meio.reverse();
    }
    const vertices: Ponto2[] = [de.p, ...meio, para.p];
    const proibidos = inflados(f.d, [de.p, para.p]);
    const preferido = (p: Ponto2): number => {
      let melhor = 0;
      let menor = Infinity;
      for (const q of niveis) {
        const d = dist(p, q.p);
        if (d < menor) { menor = d; melhor = q.n; }
      }
      return RAIO_DO_FEIXE_MM + Math.min(20, melhor * 0.6);
    };
    const emS = acomodacao(vertices, f.raio, proibidos);
    const desenho = arredondar(emS ?? ajustar(vertices, f.raio, proibidos), f.raio, emS ? () => 60 : preferido, proibidos);
    out.set(f.fio.id, { pontos: desenho.pontos, raioMinimoMm: desenho.raio, diretoMm: menorEmEsquadro(de.p, para.p, fileiras, o) });
  });
  return out;
}
