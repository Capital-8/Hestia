/** Do pedido (contornos + recortes) aos corpos prontos: a casca e cada vidro, lente, peça ou friso que ela recebe. */

import { ActionError, type JsonValue } from '@hestia/action-api';
import { objeto, type JsonObject } from '../../content/common.ts';
import { suavizar, type FormaMontada } from '../formas.ts';
import { gerarSuperficie, type Arco, type Contornos, type Secao } from './corpoContornos.ts';
import { comprimento, reamostrar } from './curva.ts';
import type { No } from './interpolar.ts';
import { escalar, menos, type V2, type V3 } from './linear.ts';
import { comQuinas, normalDaFace, normaisDosVertices, type Triangulos } from './malha3d.ts';
import { doEspaco } from './planos.ts';
import { bordaDaFace, distanciaEntre, espelharNoCorpo, trechos, voltaDe } from './simetria.ts';
import { casca, comAba, faces, preparar, projecaoDoEixo, type Projecao } from './recorte.ts';
import { lerCurva, lerReferencia, type Curva } from './sessao.ts';

const erro = (m: string): never => {
  throw new ActionError('invalid_params', m);
};
const num = (v: JsonValue | undefined, campo: string, padrao?: number): number =>
  v === undefined && padrao !== undefined ? padrao : typeof v === 'number' && Number.isFinite(v) ? v : erro(`"${campo}" deve ser número (mm)`);

function pontos2(v: JsonValue | undefined, campo: string): number[][] {
  if (!Array.isArray(v) || !v.every((p) => Array.isArray(p) && p.length >= 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)))) erro(`"${campo}" deve ser uma lista de pontos [a, b] (mm) ou o nome de uma curva traçada`);
  return v as number[][];
}

const curvasDoNome = (v: JsonValue): Curva[] => (Array.isArray(v) ? v : [v]).map((id) => lerCurva(String(id)));
const ehCurva = (v: JsonValue | undefined): v is JsonValue => typeof v === 'string' || (Array.isArray(v) && v.every((x) => typeof x === 'string'));

/** Meia seção (começa e acaba no eixo x = 0) alisada junto com o espelho: no eixo a tangente sai horizontal, sem bico. */
function alisadaNoEixo(meia: number[][]): number[][] {
  const eixo = (p: number[]): boolean => Math.abs(p[0]!) < 1e-6;
  if (meia.length < 3 || !eixo(meia[0]!) || !eixo(meia[meia.length - 1]!) || meia.some((p) => p[0]! < -1e-6)) return alisada(meia);
  const espelho = meia.slice(1, -1).reverse().map((p) => [-p[0]!, p[1]!, p[2] ?? 0]);
  return alisada([...meia, ...espelho]).slice(0, (meia.length - 1) * 6 + 1);
}

/** Pontos de controle [a, b, quina] de um contorno fechado → polilinha densa e lisa; as quinas continuam marcadas. */
function alisada(controle: number[][]): number[][] {
  const n = controle.length;
  const em = (i: number): number[] => controle[(i + n) % n]!;
  return controle.flatMap((p, i) => {
    const [a, b, c, d] = [p[2] === 1 ? p : em(i - 1), p, em(i + 1), em(i + 1)[2] === 1 ? em(i + 1) : em(i + 2)];
    return Array.from({ length: 6 }, (_, k) => {
      const t = k / 6;
      const v = [0, 1].map((e) => 0.5 * (2 * b[e]! + (c[e]! - a[e]!) * t + (2 * a[e]! - 5 * b[e]! + 4 * c[e]! - d[e]!) * t * t + (3 * b[e]! - a[e]! - 3 * c[e]! + d[e]!) * t * t * t));
      return [v[0]!, v[1]!, k === 0 ? (p[2] ?? 0) : 0];
    });
  });
}

/** Nós de um contorno: pares [y, valor] dados, ou curvas traçadas (envoltória quando o traço dá voltas em y). */
function nos(v: JsonValue | undefined, campo: string, escolher: 'max' | 'min', centroX: number | null): No[] {
  let lista: No[];
  if (ehCurva(v)) {
    lista = curvasDoNome(v).flatMap((c) => {
      if (!c.controle || !c.plano) erro(`a curva "${c.id}" não tem plano: trace de novo com "plano"`);
      const eixo = c.plano!.eixo;
      if (campo === 'meiaLargura') {
        if (eixo !== 'z') erro('"meiaLargura" por curva precisa de um traçado em plano z (vista de cima)');
        if (centroX === null) erro('informe "centroX" (mm) para medir a meia largura da curva');
        return c.controle!.map((k) => ({ y: k.p[1], v: Math.abs(k.p[0] - centroX!), quina: k.quina }));
      }
      if (eixo !== 'x') erro(`"${campo}" por curva precisa de um traçado em plano x (vista de lado)`);
      return c.controle!.map((k) => ({ y: k.p[0], v: k.p[1], quina: k.quina }));
    });
  } else lista = pontos2(v, campo).map((p) => ({ y: p[0]!, v: p[1]!, ...(p[2] === 1 ? { quina: true } : {}) }));
  lista.sort((a, b) => a.y - b.y);
  return lista.reduce<No[]>((l, q) => {
    const u = l[l.length - 1];
    if (u && q.y - u.y < 3) l[l.length - 1] = { y: u.y, v: escolher === 'max' ? Math.max(u.v, q.v) : Math.min(u.v, q.v), ...(u.quina || q.quina ? { quina: true } : {}) };
    else l.push(q);
    return l;
  }, []);
}

export function lerContornos(spec: JsonObject): Contornos {
  const centro = spec.centroX === undefined ? null : num(spec.centroX, 'centroX');
  const meia = nos(spec.meiaLargura, 'meiaLargura', 'max', centro);
  const secoes: Secao[] = (Array.isArray(spec.secoes) ? spec.secoes : []).map((bruto, i) => {
    const s = objeto(bruto, `secoes[${i}]`);
    // Curva traçada é lisa entre as quinas: sem isto os poucos pontos de controle apareciam como facetas na silhueta.
    const lista = typeof s.curva === 'string' ? alisada((lerCurva(s.curva).controle ?? erro(`a curva "${s.curva}" não tem plano`)).map((k) => [...k.p, k.quina ? 1 : 0])) : s.suave === true ? alisadaNoEixo(pontos2(s.pontos, `secoes[${i}].pontos`)) : pontos2(s.pontos, `secoes[${i}].pontos`);
    return { ...(s.y === undefined ? {} : { y: num(s.y, `secoes[${i}].y`) }), pontos: lista };
  });
  const arcos: Arco[] = (Array.isArray(spec.arcos) ? spec.arcos : []).map((bruto, i) => {
    const a = objeto(bruto, `arcos[${i}]`);
    return { y: num(a.y, `arcos[${i}].y`), z: num(a.z, `arcos[${i}].z`), raio: num(a.raio, `arcos[${i}].raio`), desde: num(a.desde, `arcos[${i}].desde`, 0) };
  });
  return {
    topo: nos(spec.topo, 'topo', 'max', centro),
    base: nos(spec.base, 'base', 'min', centro),
    meiaLargura: meia,
    secoes,
    arcos,
    arredondamento: num(spec.arredondamento, 'arredondamento', 0.6),
    centroX: centro ?? Math.max(...meia.map((q) => q.v)),
    arredondarFrente: num(spec.arredondarFrente, 'arredondarFrente', 0),
    arredondarFundo: num(spec.arredondarFundo, 'arredondarFundo', 0),
    ...(spec.passo === undefined ? {} : { passo: Math.max(10, num(spec.passo, 'passo')) }),
    pontosSecao: num(spec.pontosSecao, 'pontosSecao', (Array.isArray(spec.secoes) ? spec.secoes : []).some((s) => typeof (s as JsonObject).curva === 'string') ? 32 : 20),
  };
}

/** Fração da área do menor vão acima da qual o cruzamento é recusado. */
const CRUZAMENTO_MAXIMO = 0.25;

/** Dois vãos mais perto que isto (mm) geram aviso. */
const FOLGA_ENTRE_VAOS = 30;

const TIPOS = ['vidro', 'peca', 'vao', 'friso'] as const;
type Tipo = (typeof TIPOS)[number];

interface Regiao {
  id: string;
  o: JsonObject;
  tipo: Tipo;
  contorno: V2[];
  pr: Projecao;
}

/** Espelha a projeção no plano x = cx: o mesmo contorno recorta o outro lado. */
function espelhada(pr: Projecao, cx: number): Projecao {
  const m = (p: V3): V3 => [2 * cx - p[0], p[1], p[2]];
  const d = (v: V3): V3 => [-v[0], v[1], v[2]];
  return {
    mmPorUnidade: pr.mmPorUnidade,
    projetar: (p) => pr.projetar(m(p)),
    raio(q) {
      const r = pr.raio(q);
      return { origem: m(r.origem), direcao: d(r.direcao) };
    },
    paraOlho: (p) => d(pr.paraOlho(m(p))),
  };
}

/** Contorno 2D e a projeção em que ele vale: pontos num eixo, curva num plano ou curva traçada direto na foto. */
function contornoDe(o: JsonObject, onde: string, centro: V3, fechado: boolean): { contorno: V2[]; pr: Projecao } {
  const lado = (eixo: 'x' | 'y' | 'z', valor?: number): 1 | -1 => {
    if (o.lado === '+' || o.lado === '-') return o.lado === '+' ? 1 : -1;
    const d = valor === undefined ? 0 : valor - centro['xyz'.indexOf(eixo)]!;
    return Math.abs(d) > 1 ? (d > 0 ? 1 : -1) : eixo === 'z' ? 1 : -1;
  };
  if (o.curva !== undefined) {
    const curvas = curvasDoNome(o.curva);
    const c = curvas[0]!;
    if (c.mm && c.plano) {
      const eixo = c.plano.eixo;
      return { contorno: curvas.flatMap((x) => (x.mm ?? []).map((q) => doEspaco(q, eixo))), pr: projecaoDoEixo(eixo, lado(eixo, c.plano.valor)) };
    }
    const vista = lerReferencia(c.refId).vista ?? erro(`a referência "${c.refId}" não tem câmera`);
    const olho = vista.raio([vista.largura / 2, vista.altura / 2]).origem;
    const distancia = Math.hypot(...menos(centro, olho));
    const a = vista.projetar(centro);
    const b = vista.projetar([centro[0], centro[1], centro[2] + 100]);
    const mmPorUnidade = a && b ? 100 / Math.max(0.01, Math.hypot(a[0] - b[0], a[1] - b[1])) : distancia / vista.largura;
    return {
      contorno: curvas.flatMap((x) => x.px),
      pr: { mmPorUnidade, projetar: (p) => vista.projetar(p), raio: (q) => vista.raio(q), paraOlho: vista.paraOlho },
    };
  }
  const eixo = o.eixo === 'x' || o.eixo === 'y' || o.eixo === 'z' ? o.eixo : erro(`${onde}: dê "curva" (traçada) ou "pontos" com "eixo" x, y ou z`);
  let lista = pontos2(o.pontos, `${onde}.pontos`);
  if (o.suave === true) lista = suavizar(lista, fechado, 8, 2);
  return { contorno: lista.map((p): V2 => [p[0]!, p[1]!]), pr: projecaoDoEixo(eixo, lado(eixo)) };
}

export interface CorpoPronto {
  id: string;
  material: string | undefined;
  montada: FormaMontada;
}

const t = (n: number): string => String(Math.round(n * 1000) / 1000);

/** Forma `malha` (normais lisas, quinas preservadas) a partir de triângulos em mm. */
export function formaDeMalha(m: Triangulos): FormaMontada {
  const q = comQuinas(m);
  const min = [0, 1, 2].map((d) => Math.min(...q.p.map((p) => p[d]!))) as V3;
  const dim = [0, 1, 2].map((d) => Math.max(1, Math.max(...q.p.map((p) => p[d]!)) - min[d]!)) as V3;
  return {
    forma: {
      tipo: 'malha',
      largura: t(dim[0]),
      profundidade: t(dim[1]),
      altura: t(dim[2]),
      posicoes: q.p.flatMap((p) => [0, 1, 2].map((d) => Math.round((p[d]! - min[d]!) * 10) / 1e4)),
      normais: q.n.flatMap((n) => n.map((v) => Math.round(v * 100) / 100)),
      indices: q.t,
      dimensaoBase: [dim[0] / 1000, dim[1] / 1000, dim[2] / 1000],
      origemArquivo: 'contornos',
    },
    origem: min,
  };
}

export interface Montagem {
  corpos: CorpoPronto[];
  avisos: string[];
  /** Recortes pedidos que não geraram corpo, com o motivo. */
  naoCriados: { id: string; motivo: string }[];
  triangulos: number;
}

const copia = (m: Triangulos): Triangulos => ({ p: m.p.map((p): V3 => [...p]), t: m.t.map((f) => [...f]) });

export function montar(spec: JsonObject, superficie?: Triangulos): Montagem {
  const c = lerContornos(spec);
  const base: Triangulos & { estacoes?: number[] } = superficie ?? gerarSuperficie(c);
  const m = copia(base);
  const id = String(spec.id);
  const material = typeof spec.material === 'string' ? spec.material : undefined;
  const centro = [0, 1, 2].map((d) => (Math.min(...base.p.map((p) => p[d]!)) + Math.max(...base.p.map((p) => p[d]!))) / 2) as V3;
  const regioes: Regiao[] = [];
  const corpos: CorpoPronto[] = [];
  const avisos: string[] = [];
  const naoCriados: Montagem['naoCriados'] = [];
  const faltou = (idFalta: string, motivo: string): void => {
    naoCriados.push({ id: idFalta, motivo });
    avisos.push(`${idFalta}: ${motivo}`);
  };
  for (const [i, bruto] of (Array.isArray(spec.recortes) ? spec.recortes : []).entries()) {
    const o = objeto(bruto, `recortes[${i}]`);
    const tipo = TIPOS.includes(o.tipo as Tipo) ? (o.tipo as Tipo) : erro(`"recortes[${i}].tipo" deve ser ${TIPOS.join(', ')}`);
    const nome = typeof o.id === 'string' ? o.id : erro(`"recortes[${i}].id" é obrigatório`);
    const fechado = o.fechado !== false;
    if (tipo === 'friso' && (o.face === 'frente' || o.face === 'tras')) {
      const { pontos, fechada } = bordaDaFace(c, base, o.face, o.recuo === undefined ? undefined : num(o.recuo, 'recuo'), o.aberto === true);
      const passos = reamostrar(pontos, Math.max(8, Math.min(62, Math.ceil(comprimento(pontos, fechada) / 30))), fechada);
      corpos.push({
        id: `${id}_${nome}`,
        material: typeof o.material === 'string' ? o.material : material,
        montada: {
          forma: { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: t(num(o.diametro, 'diametro', 10)), segmentos: '8' }, caminho: { pontos: passos.map((p) => [t(p[0]!), t(p[1]!), t(p[2]!)]), ...(fechada ? { fechado: true } : {}) } },
          origem: [0, 0, 0],
        },
      });
      continue;
    }
    let r = contornoDe(o, `recortes[${i}]`, centro, fechado);
    if (o.simetrico === true) r = espelharNoCorpo(base, r.contorno, r.pr, c.centroX, centro) ?? erro(`"recortes[${i}]": o contorno não caiu no corpo para espelhar`);
    const lados = [{ sufixo: '', pr: r.pr }, ...(o.espelhar === true ? [{ sufixo: '_m', pr: espelhada(r.pr, c.centroX) }] : [])];
    for (const l of lados) {
      const corpoId = `${id}_${nome}${l.sufixo}`;
      if (tipo !== 'friso') {
        regioes.push({ id: corpoId, o, tipo, contorno: r.contorno, pr: l.pr });
        continue;
      }
      // Friso e fresta: tubo fino assentado na superfície, ao longo do contorno.
      const denso = reamostrar(r.contorno, Math.max(8, Math.min(600, Math.round((comprimento(r.contorno, fechado) * l.pr.mmPorUnidade) / 8))), fechado) as V2[];
      // Um quarto para fora: assentado no eixo do tubo, o alisamento o afundava nas curvas e a linha saía tracejada.
      const partes = trechos(base, denso, l.pr, num(o.saliencia, 'saliencia', num(o.diametro, 'diametro', 10) * 0.25), fechado);
      if (partes.length === 0) faltou(corpoId, 'o contorno não caiu no corpo');
      partes.forEach(({ pontos, inteiro }, k) => {
        const n = Math.max(2, Math.min(inteiro ? 62 : 64, Math.ceil(comprimento(pontos, inteiro) / 30)));
        const passos = reamostrar(pontos, n, inteiro);
        corpos.push({
          id: k ? `${corpoId}_${k + 1}` : corpoId,
          material: typeof o.material === 'string' ? o.material : 'comp_preto_fosco',
          montada: {
            forma: { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: t(num(o.diametro, 'diametro', 10)), segmentos: '8' }, caminho: { pontos: passos.map((p) => [t(p[0]!), t(p[1]!), t(p[2]!)]), ...(inteiro ? { fechado: true } : {}) } },
            origem: [0, 0, 0],
          },
        });
      });
    }
  }
  for (const r of regioes) preparar(m, base, r.contorno, r.pr);
  const normais = normaisDosVertices(m);
  const vazadas = new Set<number>();
  const vaos: { id: string; faces: Set<number> }[] = [];
  const area = (conjunto: Iterable<number>): number => [...conjunto].reduce((s, i) => s + Math.hypot(...normalDaFace(m, m.t[i]!)) / 2, 0);
  for (const r of regioes) {
    const dentro = faces(m, base, r.contorno, r.pr);
    if (dentro.size === 0) {
      faltou(r.id, 'o contorno não caiu no corpo (confira o eixo, o lado e as medidas)');
      continue;
    }
    const vaza = r.tipo === 'vao' || r.tipo === 'vidro' || r.o.vazar === true;
    const vidro = r.tipo === 'vidro';
    const recuo = num(r.o.recuo, 'recuo', 0);
    const espessura = num(r.o.espessura, 'espessura', 5);
    if (r.tipo === 'vao' || vidro) {
      // Dois vidros no mesmo lugar brigam na imagem. O trecho comum fica com o primeiro, cuja linha já está na malha e
      // vira a divisa limpa; cruzamento grande é erro do pedido.
      for (const outro of vaos) {
        const comuns = [...dentro].filter((i) => outro.faces.has(i));
        const parte = area(comuns) / Math.max(1, Math.min(area(dentro), area(outro.faces)));
        // Lente e vão com o MESMO contorno são de propósito.
        if (parte >= 0.98) continue;
        const pct = `${Math.round(parte * 100)}% da área`;
        if (parte > CRUZAMENTO_MAXIMO) erro(`o recorte "${r.id}" cruza o "${outro.id}" em ${pct}: ajuste um dos contornos (confira o traçado) ou junte os dois num só`);
        if (parte > 0.02) avisos.push(`"${r.id}" cruza o "${outro.id}" em ${pct}: o trecho comum ficou com "${outro.id}"`);
        for (const i of comuns) dentro.delete(i);
      }
      for (const outro of vaos) {
        const folga = distanciaEntre(m, dentro, outro.faces);
        // units-ok: aviso da ação para a IA, sempre em mm
        if (folga < FOLGA_ENTRE_VAOS) avisos.push(`"${r.id}" e "${outro.id}" ficam a ${Math.round(folga)} mm um do outro (sobra um fiapo de parede): confira os contornos; na peça real costuma haver uma coluna`);
      }
      vaos.push({ id: r.id, faces: dentro });
    }
    if (vaza) for (const i of dentro) vazadas.add(i);
    if (r.o.moldura !== undefined) {
      const volta = voltaDe(m, dentro);
      if (volta.length) {
        const passos = reamostrar(volta, Math.max(8, Math.min(62, Math.ceil(comprimento(volta, true) / 30))), true);
        corpos.push({
          id: `${r.id}_moldura`,
          material: typeof r.o.materialMoldura === 'string' ? r.o.materialMoldura : 'comp_preto_fosco',
          montada: {
            forma: { tipo: 'varredura', perfil: { tipo: 'circulo', diametro: t(num(r.o.moldura, 'moldura')), segmentos: '8' }, caminho: { pontos: passos.map((p) => [t(p[0]!), t(p[1]!), t(p[2]!)]), fechado: true } },
            origem: [0, 0, 0],
          },
        });
      }
    }
    if (r.tipo === 'vao') continue;
    // Sobre a superfície: sobressai e afunda nela. Num vão: atravessa a pele (ou fica no fundo dele), com aba presa em volta.
    const saliencia = vaza ? (recuo > 0 ? -recuo : -0.5) : num(r.o.saliencia, 'saliencia', 1.5);
    const aba = vaza ? comAba(m, dentro) : undefined;
    // A aba não entra no vão vizinho.
    if (aba) for (const outro of vaos) if (outro.faces !== dentro) for (const i of outro.faces) aba.delete(i);
    const peca = aba ? new Set([...dentro, ...aba]) : dentro;
    corpos.push({
      id: r.id,
      material: typeof r.o.material === 'string' ? r.o.material : vidro ? 'comp_vidro_fume' : material,
      montada: formaDeMalha(casca(m, peca, saliencia, espessura, normais, aba)),
    });
  }
  // Com vãos, o corpo vira casca com parede: fechado, e é nela que os vidros e as peças embutidas se prendem.
  const pele = vazadas.size ? casca(m, new Set(m.t.map((_, i) => i).filter((i) => !vazadas.has(i))), 0, num(spec.espessura, 'espessura', 12), normais) : m;
  corpos.unshift({ id, material, montada: formaDeMalha(pele) });
  return { corpos, avisos, naoCriados, triangulos: pele.t.length };
}

/** Volume assinado (mm cúbicos): positivo quando as faces olham para fora. */
export function volume(m: Triangulos): number {
  return m.t.reduce((s, f) => {
    const [a, b, c] = f.map((i) => m.p[i]!) as [V3, V3, V3];
    return s + escalar(a, [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]) / 6;
  }, 0);
}
