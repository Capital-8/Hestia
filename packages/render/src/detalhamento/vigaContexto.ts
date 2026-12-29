import {
  barrasDoElemento,
  findBeamType,
  isBeam,
  posicoesComBarrasDoElemento,
  chavePosicaoBarra,
  type ArmaduraBarra,
  type Beam,
  type BeamType,
  conferirNegativas,
  apoiosIntermediariosDaViga,
  vaosDaViga,
  type NegativaConferida,
  type PosicaoBarra,
  type Project,
  type VaoViga,
} from '@hestia/model';
import { compararMarcas, gruposDePecasIguais, tituloDeIguais } from './iguais.ts';
import type { Lang } from '../i18n.ts';
import { cotasComPernas, formaDaPosicao } from './formaTrechos.ts';
import type { PapelTraco, PerfilCor } from './estilo.ts';
import type { OpcoesDetalhe } from './tipos.ts';
import {
  apoiosDaViga,
  apoiosIntermediariosDoDesenho,
  cruzamentoNoCorte,
  espacamentoNominalCm,
  projetarBarras,
  quadroDaViga,
  vizinhoAlinhadoNaPonta,
  zonasDeEstribo,
  type ApoioViga,
  type BarraProjetada,
  type QuadroViga,
  type VizinhoViga,
  type ZonaEstribo,
} from './vigaDados.ts';

/** Uma posição (N) de barra longitudinal ou de pele pronta para virar uma linha da elevação (tudo em m reais). */
export interface LinhaBarra {
  posicao: PosicaoBarra;
  /** Barras desta linha (mesma face e mesmo trecho). */
  quantidade: number;
  face: 'sup' | 'inf' | 'pele';
  sMin: number;
  sMax: number;
  /** Altura média da barra (m acima da face de baixo). */
  h: number;
  /** Pernas dobradas nas pontas (m); 0 = sem perna. Apontam para dentro da viga. */
  perna0: number;
  perna1: number;
  /** Trecho reto entre as dobras (m), medida do desenho. */
  retoM: number;
  /** Cotas escritas (cm): os trechos do detalhe de dobramento, com `perna0` do lado de `sMin`. `null` = só o detalhe descreve. */
  cotas: { reto: number; perna0?: number; perna1?: number } | null;
  barraProj: BarraProjetada;
}

export interface PosicaoEstribo {
  posicao: PosicaoBarra;
  zonas: ZonaEstribo[];
  modelo: BarraProjetada;
}

export interface CorteViga {
  id: string;
  s: number;
  /** Vão a que o corte pertence (nas vigas com apoios intermediários). */
  vao?: number;
}

export interface ContextoViga {
  beam: Beam;
  tipo: BeamType;
  marca: string;
  /** Marca do título da elevação (com as vigas iguais). */
  tituloMarca: string;
  q: QuadroViga;
  apoios: ApoioViga[];
  /** Vigas vizinhas alinhadas que recebem barras prolongadas além das pontas. */
  vizinhos: VizinhoViga[];
  /** Apoios intermediários (pilares e vigas de apoio que cruzam o eixo) e os vãos derivados, com os nomes `V1a`, `V1b`. */
  intermediarios: ApoioViga[];
  vaos: VaoViga[];
  /** Negativas lançadas conferidas com os apoios de hoje. */
  negativas: NegativaConferida[];
  barras: BarraProjetada[];
  /** Número da posição (N) de cada barra. */
  numeros: Map<ArmaduraBarra, number>;
  linhas: LinhaBarra[];
  estribos: PosicaoEstribo[];
  cortes: CorteViga[];
  lang: Lang;
  perfil: PerfilCor;
  coresTraco?: Readonly<Partial<Record<PapelTraco, string>>>;
  escalaElevacao: number;
  escalaCorte: number;
  escalaGanchos: number;
  avisos: string[];
}

function linhaDaPosicao(posicao: PosicaoBarra, bp: BarraProjetada, quantidade: number, altura: number): LinhaBarra {
  const ss = bp.pts.map((p) => p.s);
  const sMin = Math.min(...ss);
  const sMax = Math.max(...ss);
  const h = bp.pts.reduce((a, p) => a + p.h, 0) / Math.max(1, bp.pts.length);
  const c = posicao.forma.cotasMm.map((v) => v / 1000);
  let perna0 = 0;
  let perna1 = 0;
  let retoM = Math.max(0, sMax - sMin);
  const primeiroVertical = bp.pts.length > 1 && Math.abs(bp.pts[1]!.s - bp.pts[0]!.s) < 1e-4 && Math.abs(bp.pts[1]!.h - bp.pts[0]!.h) > 1e-4;
  if (posicao.forma.codigo === 'U' && c.length >= 3) {
    perna0 = c[0]!;
    retoM = c[1]!;
    perna1 = c[2]!;
  } else if (posicao.forma.codigo === 'L' && c.length >= 2) {
    retoM = c[0]!;
    if (primeiroVertical) perna0 = c[1]!;
    else perna1 = c[1]!;
  } else if (posicao.forma.codigo === 'reta' && c.length >= 1) {
    retoM = c[0]!;
  }
  const face: LinhaBarra['face'] = posicao.papel === 'pele' ? 'pele' : h >= altura / 2 ? 'sup' : 'inf';
  const trechos = cotasComPernas(formaDaPosicao(bp.barra, posicao.comprimentoUnitarioCm));
  // Os trechos vêm na ordem dos pontos da barra; se ela corre de sMax para sMin, a primeira perna é a do lado de sMax.
  const invertida = (bp.pts[0]?.s ?? 0) > (bp.pts[bp.pts.length - 1]?.s ?? 0);
  let cotas: LinhaBarra['cotas'] = null;
  if (trechos) {
    const [p0, p1] = invertida ? [trechos.fim, trechos.inicio] : [trechos.inicio, trechos.fim];
    cotas = { reto: trechos.principal, ...(p0 !== undefined ? { perna0: p0 } : {}), ...(p1 !== undefined ? { perna1: p1 } : {}) };
    // Barras com gancho de 90°/180° (inclusive as peças de barra emendada): as pernas vêm das cotas do dobramento.
    if (perna0 === 0 && cotas.perna0 !== undefined) perna0 = cotas.perna0 / 100;
    if (perna1 === 0 && cotas.perna1 !== undefined) perna1 = cotas.perna1 / 100;
  }
  return { posicao, quantidade, face, sMin, sMax, h, perna0, perna1, retoM, cotas, barraProj: bp };
}

/** Vigas vizinhas alinhadas que recebem barras prolongadas além das pontas (lidas das barras geradas). */
function vizinhosDaViga(project: Project, beam: Beam, extensao?: { min: number; max: number }): VizinhoViga[] {
  const tipo = findBeamType(project, beam.typeId);
  const q = quadroDaViga(project, beam, tipo);
  let ext = extensao;
  if (!ext) {
    const ss = projetarBarras(q, barrasDoElemento(project, beam))
      .filter((b) => b.barra.papel !== 'estribo' && b.barra.papel !== 'estriboVertical')
      .flatMap((b) => b.pts.map((p) => p.s));
    if (ss.length === 0) return [];
    ext = { min: Math.min(...ss), max: Math.max(...ss) };
  }
  const out: VizinhoViga[] = [];
  if (ext.min < -1e-6) {
    const viz = vizinhoAlinhadoNaPonta(project, beam, q.L, 'inicio', ext);
    if (viz) out.push(viz);
  }
  if (ext.max > q.L + 1e-6) {
    const viz = vizinhoAlinhadoNaPonta(project, beam, q.L, 'fim', ext);
    if (viz) out.push(viz);
  }
  return out;
}

/** Monta tudo o que os desenhos da viga leem do app; `null` quando o elemento não é uma viga. */
export function montarContextoViga(project: Project, beamId: string, opcoes: OpcoesDetalhe = {}): ContextoViga | null {
  const beam = project.elements[beamId];
  if (!beam || !isBeam(beam)) return null;
  const tipo = findBeamType(project, beam.typeId);
  const q = quadroDaViga(project, beam, tipo);
  const avisos: string[] = [];
  const barras = projetarBarras(q, barrasDoElemento(project, beam));
  const pos = posicoesComBarrasDoElemento(project, beam);
  if (pos.length === 0) avisos.push('sem-armadura');
  // Cada posição é dona exatamente das barras da sua chave (a mesma da tabela).
  const porChave = new Map<string, BarraProjetada[]>();
  for (const b of barras) {
    const k = chavePosicaoBarra(b.barra);
    const l = porChave.get(k);
    if (l) l.push(b);
    else porChave.set(k, [b]);
  }
  const linhas: LinhaBarra[] = [];
  const numeros = new Map<ArmaduraBarra, number>();
  const estribos: PosicaoEstribo[] = [];
  for (const { posicao } of pos) {
    const grupo = porChave.get(posicao.chave);
    if (!grupo || grupo.length === 0) continue;
    for (const b of grupo) numeros.set(b.barra, posicao.numero);
    if (posicao.papel === 'estribo' || posicao.papel === 'estriboVertical') {
      estribos.push({ posicao, zonas: zonasDeEstribo(grupo), modelo: grupo[0]! });
    } else if (posicao.papel === 'longitudinal' || posicao.papel === 'pele') {
      // Uma linha por face e por trecho ocupado: a mesma posição pode estar em cima e embaixo, ou nas duas pontas da viga;
      // cada linha mostra a SUA quantidade, e a soma é a quantidade da tabela.
      const partes = new Map<string, BarraProjetada[]>();
      for (const b of grupo) {
        const ss = b.pts.map((p) => p.s);
        const h = b.pts.reduce((a, p) => a + p.h, 0) / Math.max(1, b.pts.length);
        const k = `${posicao.papel === 'pele' ? 'pele' : h >= q.altura / 2 ? 'sup' : 'inf'}|${Math.min(...ss).toFixed(2)}|${Math.max(...ss).toFixed(2)}`; // units-ok: chave de cache ou de deduplicação em memória, nunca exibida
        const l = partes.get(k);
        if (l) l.push(b);
        else partes.set(k, [b]);
      }
      for (const parte of partes.values()) linhas.push(linhaDaPosicao(posicao, parte[0]!, parte.length, q.altura));
    }
  }
  const marca = beam.marca ?? (beam.mark || beam.id);
  // Cortes: com um vão só, A perto do apoio inicial e B no meio do vão; com apoios intermediários, um por vão DISTINTO
  // (mesma armadura no meio do vão e mesmos estribos = mesmo corte). Sempre sobre um estribo (a seção mostra o estribo cortado).
  const sEst = estribos.flatMap((e) => e.zonas.flatMap((z) => z.barras)).map((b) => b.pts.reduce((a, p) => a + p.s, 0) / Math.max(1, b.pts.length));
  const perto = (alvo: number, de = 0, ate = q.L): number => {
    const dentro = sEst.filter((s) => s >= de && s <= ate);
    const lista = dentro.length > 0 ? dentro : sEst;
    return lista.length === 0 ? alvo : lista.reduce((m, s) => (Math.abs(s - alvo) < Math.abs(m - alvo) ? s : m), lista[0]!);
  };
  let intermediarios = apoiosIntermediariosDoDesenho(project, beam);
  let apoios = apoiosDaViga(project, beam, q.L);
  // Peças iguais agrupadas no mesmo desenho: o apoio mostra o nome de cada viga do grupo na mesma posição
  // (ex.: V23=V24=V25 apoia em P14, P15 e P16). Mantém o desenho de cada peça igual, só completa os nomes.
  const grupo = gruposDePecasIguais(project).porId.get(beam.id);
  if (grupo && grupo.ids.length > 1) {
    const outros = grupo.ids.filter((id) => id !== beam.id).map((id) => project.elements[id]).filter((e): e is Beam => !!e && isBeam(e));
    if (outros.length > 0) {
      const completar = (base: ApoioViga[], deOutro: (o: Beam) => ApoioViga[]): ApoioViga[] =>
        base.map((a) => {
          const nomes: string[] = [a.nome];
          for (const o of outros) {
            const par = deOutro(o).find((x) => Math.abs(x.s - a.s) < 0.02 && (x.tipo ?? 'pilar') === (a.tipo ?? 'pilar'));
            if (par && par.nome && !nomes.includes(par.nome)) nomes.push(par.nome);
          }
          return nomes.length > 1 ? { ...a, nome: nomes.sort(compararMarcas).join(', ') } : a;
        });
      apoios = completar(apoios, (o) => apoiosDaViga(project, o, q.L));
      intermediarios = completar(intermediarios, (o) => apoiosIntermediariosDoDesenho(project, o));
    }
  }
  const vaos = vaosDaViga(beam, intermediarios);
  const negativas = conferirNegativas(beam, apoiosIntermediariosDaViga(project, beam));
  const ehNegativa = (barra: ArmaduraBarra, bp: BarraProjetada): boolean => {
    if (negativas.length === 0 || barra.face !== 'superior') return false;
    const ss = bp.pts.map((p) => p.s);
    const a = Math.min(...ss);
    const b = Math.max(...ss);
    return negativas.some((n) => {
      const ini = Math.max(0, n.negativa.s - n.negativa.esquerdaM);
      const fim = Math.min(q.L, n.negativa.s + n.negativa.direitaM);
      return n.negativa.bitolaMm === barra.bitolaMm && Math.abs(a - ini) < 0.06 && Math.abs(b - fim) < 0.06;
    });
  };
  /** Assinatura do corte: barras que cruzam (posição, bitola, camada, número e natureza), estribo (bitola/número/espaçamento), sem o lado do gancho. */
  const assinarCorte = (sCorte: number): string => {
    const assin = barras
      .filter((b) => b.barra.papel !== 'estribo' && b.barra.papel !== 'estriboVertical')
      .map((b) => {
        const x = cruzamentoNoCorte(b, sCorte);
        if (!x) return null;
        return [
          b.barra.papel,
          b.barra.face ?? '',
          b.barra.bitolaMm,
          b.barra.camada ?? 0,
          numeros.get(b.barra) ?? '',
          ehNegativa(b.barra, b) ? 1 : 0,
          Math.round(x.n * 1e4),
          Math.round(x.h * 1e4),
        ].join(':');
      })
      .filter((x): x is string => x !== null)
      .sort()
      .join('|');
    let estribo: { e: PosicaoEstribo; z: ZonaEstribo; d: number } | null = null;
    for (const e of estribos) {
      for (const z of e.zonas) {
        for (const b of z.barras) {
          const sb = b.pts.reduce((a, p) => a + p.s, 0) / Math.max(1, b.pts.length);
          const d = Math.abs(sb - sCorte);
          if (!estribo || d < estribo.d) estribo = { e, z, d };
        }
      }
    }
    const est = estribo
      ? [
          estribo.e.posicao.papel,
          estribo.e.posicao.numero,
          estribo.e.posicao.bitolaMm,
          espacamentoNominalCm(estribo.z, estribo.e.posicao.espacamentoCm) ?? '',
          Math.round(estribo.z.passoM * 1e4),
        ].join(':')
      : 'sem';
    return `${assin}#${est}`;
  };
  const cortes: CorteViga[] = [];
  interface CandidatoCorte { s: number; vao?: number; comprimento: number; chave: string }
  let selecionados: CandidatoCorte[] = [];
  if (vaos.length <= 1) {
    const sA = perto(Math.min(0.6, q.L * 0.15));
    const sB = perto(q.L * 0.5);
    const lista: CandidatoCorte[] = [{ s: sA, comprimento: q.L, chave: assinarCorte(sA) }];
    if (Math.abs(sB - sA) > q.L * 0.1) lista.push({ s: sB, comprimento: q.L, chave: assinarCorte(sB) });
    for (const c of lista) if (!selecionados.some((x) => x.chave === c.chave)) selecionados.push(c);
  } else {
    // Um corte por seção distinta; quando a mesma seção serve a vários vãos, fica no MEIO DO MAIOR VÃO.
    const porChave = new Map<string, CandidatoCorte>();
    for (const v of vaos) {
      const s = perto((v.de + v.ate) / 2, v.de, v.ate);
      const chave = assinarCorte(s);
      const comprimento = v.ate - v.de;
      const atual = porChave.get(chave);
      if (!atual || comprimento > atual.comprimento + 1e-6) porChave.set(chave, { s, vao: v.indice, comprimento, chave });
    }
    selecionados = [...porChave.values()];
    const vistas = new Set(selecionados.map((x) => x.chave));
    for (const n of negativas) {
      if (!n.apoio) continue;
      const lado = n.apoio.s + n.apoio.larguraM / 2 + 0.12;
      const vao = vaos.findIndex((v) => lado >= v.de && lado <= v.ate);
      if (vao < 0) continue;
      const s = perto(lado, n.apoio.s + n.apoio.larguraM / 2, vaos[vao]!.ate);
      const chave = assinarCorte(s);
      if (vistas.has(chave)) continue;
      vistas.add(chave);
      selecionados.push({ s, vao, comprimento: vaos[vao]!.ate - vaos[vao]!.de, chave });
    }
  }
  selecionados.sort((a, b) => a.s - b.s);
  selecionados.slice(0, 4).forEach((c, i) => cortes.push({ id: String.fromCharCode(65 + i), s: c.s, ...(c.vao !== undefined ? { vao: c.vao } : {}) }));
  let vizinhos: VizinhoViga[] = [];
  if (linhas.length > 0) {
    const sMinLinhas = Math.min(...linhas.map((l) => l.sMin));
    const sMaxLinhas = Math.max(...linhas.map((l) => l.sMax));
    vizinhos = vizinhosDaViga(project, beam, { min: sMinLinhas, max: sMaxLinhas });
    // Peças iguais: o nome do vizinho alinhado também lista todos os vizinhos do grupo, na mesma ordem das peças.
    if (grupo && grupo.ids.length > 1 && vizinhos.length > 0) {
      const outros = grupo.ids.filter((id) => id !== beam.id).map((id) => project.elements[id]).filter((e): e is Beam => !!e && isBeam(e));
      if (outros.length > 0) {
        const deOutro = new Map<Beam, VizinhoViga[]>(outros.map((o) => [o, vizinhosDaViga(project, o)]));
        vizinhos = vizinhos.map((v) => {
          const nomes: string[] = [v.nome];
          for (const o of outros) {
            const par = deOutro.get(o)?.find((x) => x.lado === v.lado);
            if (par && par.nome && !nomes.includes(par.nome)) nomes.push(par.nome);
          }
          return nomes.length > 1 ? { ...v, nome: nomes.sort(compararMarcas).join(', ') } : v;
        });
      }
    }
  }
  return {
    beam,
    tipo,
    marca,
    tituloMarca: tituloDeIguais(marca, opcoes.marcasIguais),
    q,
    apoios,
    vizinhos,
    intermediarios,
    vaos,
    negativas,
    barras,
    numeros,
    linhas,
    estribos,
    cortes,
    lang: opcoes.lang ?? project.lang ?? 'pt',
    perfil: opcoes.perfil ?? 'mono',
    ...(opcoes.coresTraco ? { coresTraco: opcoes.coresTraco } : {}),
    escalaElevacao: opcoes.escalaElevacao ?? 50,
    escalaCorte: opcoes.escalaCorte ?? 25,
    escalaGanchos: opcoes.escalaGanchos ?? 5,
    avisos,
  };
}
