/**
 * Ajuste das partes: cada parte que é um recorte sobre a superfície tem o recorte refeito pelo traçado da própria foto
 * (decalque), pela câmera acertada. Só fica o que melhora a parte sem piorar nenhuma outra; a simetria é a do recorte.
 */

import { ActionError, type ActionContext, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import type { Familia } from '@hestia/model';
import { textos, type JsonObject } from '../../../content/common.ts';
import { gravar, lerFamilia } from '../../apoio.ts';
import type { V2, V3 } from '../linear.ts';
import { corposVistos } from '../conferencia/acao.ts';
import { vistaAjustada } from '../conferencia/camera.ts';
import { corpoContornosActions } from '../acoesCorpoContornos.ts';
import { guardarCorpo, guardarCurva, guardarReferencia, lerCorpo, lerCurva, lerReferencia, mapas, type CorpoGuardado } from '../sessao.ts';
import { medeNoEixo, nomeBase } from './cobertura.ts';
import { pecaDisputada } from './incoerencia.ts';
import { daParte, media, perda, recusa, type Placar } from './decisao.ts';
import { ajustarForma } from './formaSimples.ts';
import { previsor } from './previsao.ts';
import { prepararJuntas } from './camerasJuntas.ts';
import { casa, medirVista, type VistaPronta } from './conferirPartes.ts';
import { contar, preencher } from './mapa.ts';

function placar(f: Familia, vistas: readonly VistaPronta[]): Placar {
  const corpos = corposVistos(f);
  const p: Placar = new Map();
  for (const v of vistas) {
    const m = medirVista(corpos, v);
    if (!m.confiavel) continue;
    for (const parte of m.partes) if (!v.fora.has(parte.parte)) p.set(`${v.ref.id}|${parte.parte}`, { coincidencia: parte.coincidencia, ...(parte.forma ? { forma: parte.forma } : {}) });
  }
  return p;
}

interface Alvo {
  corpo: string;
  guardado: CorpoGuardado;
  recorte: JsonObject;
}

/** O que a IA precisa fazer para a parte passar a ser ajustável. */
function comoFicarAjustavel(f: Familia, nome: string, padroes: readonly string[], curva: string): string {
  const meus = (f.corpos ?? []).filter((c) => casa(c.id, padroes));
  const recortar = `criador.recorte {familiaId, corpo, recortes:[{id, tipo:"peca"|"vidro"|"friso", curva:"${curva}"}]} sobre um corpo de criador.contornos`;
  if (meus.length === 0) return `"${nome}" não tem corpo ligado: ponha "corpo" na parte (criador.mapear) ou crie a peça com ${recortar}`;
  const doRecorte = (f.corpos ?? []).some((b) => (lerCorpo(f.id, b.id)?.spec.recortes as JsonObject[] | undefined)?.some((r) => casa(`${b.id}_${String(r.id)}`, padroes)));
  if (doRecorte) return `"${nome}" é só linha (friso): para ajustar sozinha, faça a região com ${recortar}, ou mude os pontos da linha (mesmo id)`;
  return `"${nome}" é um corpo separado: mude tamanho e posição com criador.corpo (mesmo id) pelos números de criador.partes; só recortes (${recortar}) se ajustam sozinhos`;
}

const temForma = (r: JsonObject): boolean => Array.isArray(r.pontos) && typeof r.eixo === 'string';

/** O recorte com o traçado novo: peça de forma dada muda de lugar, tamanho, giro e cantos; a outra copia o traçado. */
function comTracado(r: JsonObject, curva: string, poligono: readonly V3[], olho: V3): JsonObject {
  if (!temForma(r)) {
    const { pontos: _p, eixo: _e, lado: _l, suave: _s, ...resto } = r;
    return { ...resto, curva };
  }
  const [i, j] = r.eixo === 'x' ? [1, 2] : r.eixo === 'y' ? [0, 2] : [0, 1];
  const forma = (r.pontos as number[][]).map((p): V2 => [p[0]!, p[1]!]);
  const novos = ajustarForma(forma, poligono.map((p): V2 => [p[i!]!, p[j!]!]), [!medeNoEixo(olho, i!), !medeNoEixo(olho, j!)]);
  return { ...r, pontos: novos.map((p) => p.map((v) => Math.round(v * 10) / 10)) };
}

/** Os recortes (de corpos feitos por contornos) que são esta parte. A moldura acompanha o recorte. */
function recortesDe(f: Familia, padroes: readonly string[]): Alvo[] {
  const saida: Alvo[] = [];
  for (const c of f.corpos ?? []) {
    const guardado = lerCorpo(f.id, c.id);
    if (!guardado) continue;
    for (const r of (guardado.spec.recortes ?? []) as JsonObject[]) {
      // O recorte espelhado faz também o corpo "_m": marcar o outro lado é marcar o mesmo recorte.
      const feitos = [`${c.id}_${String(r.id)}`, ...(r.espelhar === true ? [`${c.id}_${String(r.id)}_m`] : [])];
      if (feitos.some((id) => casa(id, padroes)) && r.tipo !== 'friso') saida.push({ corpo: c.id, guardado, recorte: r });
    }
  }
  return saida;
}

export interface ParteAjustada {
  parte: string;
  antes: number;
  depois: number;
  situacao: 'ajustada' | 'já conferia' | 'mantida' | 'não ajustável';
  motivo?: string;
}

interface Proposta {
  nome: string;
  corpo: string;
  recortes: JsonObject[];
  /** Chaves "vista|parte" que mudam com ela. */
  chaves: string[];
  ganho: number;
  vista: string;
}

export interface Ajustado {
  familia: Familia;
  partes: ParteAjustada[];
  mudou: boolean;
  /** ms: medir antes, escolher pela projeção, refazer e conferir. */
  tempos: { medirMs: number; escolherMs: number; refazerMs: number; refeitas: number };
}

export async function ajustarPartes(ctx: ActionContext, familiaId: string, refIds: readonly string[]): Promise<Ajustado> {
  const original = lerFamilia(ctx, familiaId);
  const recorte = corpoContornosActions.find((a) => a.id === 'criador.recorte')!;
  let relogio = performance.now();
  const volta = (): number => {
    const agora = performance.now();
    const d = Math.round(agora - relogio);
    relogio = agora;
    return d;
  };
  const iniciais = corposVistos(original);
  const { vistas } = prepararJuntas(
    iniciais,
    refIds.map((id) => {
      const mapa = mapas.get(id);
      if (!mapa) throw new ActionError('not_found', `a referência "${id}" não tem mapa de partes: use criador.mapear`);
      return { ref: lerReferencia(id), mapa };
    }),
  );
  /**
   * O traçado novo é projetado pela câmera acertada, numa cópia da referência: os recortes que já existiam continuam
   * com a câmera em que foram traçados e não saem do lugar.
   */
  const curvaAcertada = (v: VistaPronta, nome: string): string => {
    const id = `${v.ref.id}#ajuste`;
    const vista = v.ref.camera ? vistaAjustada(v.ref.camera, v.centro, v.foto.achada.ajuste, v.ref.raster.largura, v.ref.raster.altura) : v.ref.vista!;
    guardarReferencia({ ...v.ref, id, vista });
    const curva = `${id}/${nome}`;
    guardarCurva({ ...lerCurva(`${v.ref.id}/${nome}`), id: curva, refId: id });
    return curva;
  };

  const marcaDe = (chave: string): { corpos: readonly string[] } => {
    const [vista, nome] = chave.split('|');
    return vistas.find((v) => v.ref.id === vista)!.partes.find((p) => p.marca.nome === nome)!.marca;
  };
  const disputa = pecaDisputada(iniciais, vistas.map((v) => v.partes.map((p) => p.marca)));
  if (disputa) throw new ActionError('invalid_params', disputa);
  const todos = [...new Set(vistas.flatMap((v) => v.partes.map((p) => p.marca.nome)))];
  // Uma peça por nome sem o lado: os recortes espelhados fazem dos dois lados a mesma coisa.
  const nomes = [...new Set(todos.map(nomeBase))];
  const marcasDe = (nome: string): { corpos: string[]; nome: string; ref: string } => {
    const achadas = vistas.flatMap((v) => v.partes.filter((p) => nomeBase(p.marca.nome) === nome).map((p) => ({ p, ref: v.ref.id })));
    return { corpos: [...new Set(achadas.flatMap((a) => a.p.marca.corpos))], nome: achadas[0]!.p.marca.nome, ref: achadas[0]!.ref };
  };
  const inicio = placar(original, vistas);
  const medirMs = volta();

  // 1. Escolher as trocas só pela projeção do traçado sobre a superfície atual.
  const prever = previsor(iniciais, vistas);
  let atual = inicio;
  const propostas: Proposta[] = [];
  const motivos = new Map<string, string>();
  const feitos = new Set<string>();
  const naoAjustaveis = new Set<string>();
  for (const nome of nomes) {
    const medidas = daParte(inicio, nome);
    if (medidas.length === 0 || media(medidas) === 0) motivos.set(nome, medidas.length ? 'sem peça correspondente no modelo' : 'nenhuma vista confiável a mede');
    if (motivos.has(nome) || media(daParte(atual, nome)) >= 90) continue;
    const marca = marcasDe(nome);
    const alvos = recortesDe(original, marca.corpos);
    if (alvos.length === 0) {
      motivos.set(nome, comoFicarAjustavel(original, marca.nome, marca.corpos, `${marca.ref}/${marca.nome}`));
      naoAjustaveis.add(nome);
      continue;
    }
    const ids = alvos.map((a) => `${a.corpo}_${String(a.recorte.id)}`);
    if (ids.some((id) => feitos.has(id))) {
      motivos.set(nome, 'a mesma peça já foi refeita pelo traçado de outra parte');
      continue;
    }
    // Da vista que mostra a parte maior e inteira sai o melhor decalque.
    const candidatas = vistas
      // Só o lado que o recorte desenha: o traçado do lado espelhado trocaria um lado pelo outro.
      .flatMap((v) => v.partes.filter((p) => nomeBase(p.marca.nome) === nome && !p.marca.cortada && !v.fora.has(p.marca.nome) && alvos.some((al) => casa(`${al.corpo}_${String(al.recorte.id)}`, p.marca.corpos))).map((p) => ({ v, marcada: p.marca.nome, area: contar(preencher(p.linha.map(([x, y]) => [x / 2, y / 2]), Math.ceil(v.ref.raster.largura / 2), Math.ceil(v.ref.raster.altura / 2))) / (v.ref.raster.largura * v.ref.raster.altura) })))
      .sort((a, b) => b.area - a.area)
      .slice(0, 2);
    const recusas: string[] = [];
    for (const { v, marcada } of candidatas) {
      const curva = curvaAcertada(v, marcada);
      const poligono = prever.assentar(lerReferencia(`${v.ref.id}#ajuste`).vista!, lerCurva(curva).px);
      // Forma dada em pontos: quem vai para as vistas é ela, já no lugar novo, sobre a superfície.
      const dada = alvos.find(({ recorte: r }) => temForma(r))?.recorte;
      const olho = v.foto.vista.paraOlho(poligono[0] ?? v.centro);
      const visivel = dada && poligono.length >= 3 ? prever.assentarForma(comTracado(dada, curva, poligono, olho), poligono) : poligono;
      if (poligono.length < 3 || visivel.length < 3) {
        recusas.push(`${v.ref.id}: o traçado não cai sobre a superfície do móvel (confira a marca e a câmera)`);
        continue;
      }
      const espelhar = alvos.some(({ recorte: r }) => r.espelhar === true || r.simetrico === true);
      const depois: Placar = new Map(atual);
      const chaves: string[] = [];
      for (const chave of inicio.keys()) {
        const [vista, parte] = chave.split('|') as [string, string];
        if (!recortesDe(original, marcaDe(chave).corpos).some((a) => ids.includes(`${a.corpo}_${String(a.recorte.id)}`))) continue;
        const visto = prever.ver(vista, parte, visivel, espelhar);
        if (!visto) continue;
        depois.set(chave, visto);
        chaves.push(chave);
      }
      const porque = recusa(inicio, atual, depois, nome);
      if (porque) {
        recusas.push(`${v.ref.id} (previsto): ${porque}`);
        continue;
      }
      // Todos os recortes da parte (refletor e lente, por exemplo) seguem o mesmo traçado.
      for (const corpo of new Set(alvos.map((a) => a.corpo))) {
        const recortes = alvos.filter((a) => a.corpo === corpo).map(({ recorte: r }) => comTracado(r, curva, poligono, olho));
        propostas.push({ nome, corpo, recortes, chaves, ganho: media(daParte(depois, nome)) - media(daParte(atual, nome)), vista: v.ref.id });
      }
      atual = depois;
      for (const id of ids) feitos.add(id);
      break;
    }
    if (recusas.length && !propostas.some((p) => p.nome === nome)) motivos.set(nome, recusas.join('; '));
  }
  const escolherMs = volta();

  // 2. Refazer a geometria com as escolhidas e conferir de verdade; o que não se confirmar sai, e refaz-se uma vez.
  const guardados = new Map(propostas.map((p) => [p.corpo, lerCorpo(original.id, p.corpo)!]));
  const desfazer = (): void => {
    for (const [corpo, g] of guardados) guardarCorpo(original.id, corpo, g);
  };
  let familia = original;
  let medido = inicio;
  let lista = propostas;
  let refeitas = 0;
  const descartar = (nome: string, porque: string): void => {
    motivos.set(nome, porque);
    lista = lista.filter((p) => p.nome !== nome);
  };
  for (let tentativa = 0; tentativa < 6 && lista.length; tentativa++) {
    desfazer();
    familia = original;
    let falhou = false;
    for (const corpo of new Set(lista.map((p) => p.corpo))) {
      const doCorpo = lista.filter((p) => p.corpo === corpo);
      let erro = '';
      try {
        const r = await recorte.run({ ...ctx, read: () => comFamilia(ctx, familia) }, { familiaId: original.id, corpo, recortes: doCorpo.flatMap((p) => p.recortes) });
        refeitas++;
        familia = familiaDe(r, familia);
        erro = ((r.result as { naoCriados?: unknown[] } | undefined)?.naoCriados ?? []).map((n) => JSON.stringify(n)).join(' ');
      } catch (e) {
        if (!(e instanceof ActionError)) throw e;
        erro = e.message.replace(/^.*Motivo: /, '');
      }
      if (erro) {
        const culpada = doCorpo.find((p) => p.recortes.some((r) => erro.includes(`"${p.corpo}_${String(r.id)}"`) || erro.includes(`"${p.corpo}_${String(r.id)}_m"`))) ?? doCorpo.reduce((a, b) => (b.ganho < a.ganho ? b : a));
        descartar(culpada.nome, `${culpada.vista}: o recorte não cabe (${erro.slice(0, 110)})`);
        falhou = true;
        break;
      }
    }
    if (falhou) {
      familia = original;
      medido = inicio;
      continue;
    }
    medido = placar(familia, vistas);
    const ruins = lista.flatMap((p) => {
      const porque = falhaNaConferencia(inicio, medido, p);
      return porque ? [{ p, porque }] : [];
    });
    const solta = [...inicio.keys()].find((k) => perda(inicio, medido, k));
    if (!ruins.length && !solta) break;
    if (ruins.length) for (const { p, porque } of ruins) descartar(p.nome, `${p.vista}: ${porque}`);
    else {
      const menor = lista.reduce((a, b) => (b.ganho < a.ganho ? b : a));
      descartar(menor.nome, `${menor.vista}: depois de refeito piora ${perda(inicio, medido, solta!)}`);
    }
    familia = original;
    medido = inicio;
  }
  if (familia === original) {
    desfazer();
    medido = inicio;
  }
  const refazerMs = volta();

  const feitas = new Set(familia === original ? [] : lista.map((p) => p.nome));
  const exata = (p: Placar, n: string): number[] => [...p].filter(([k]) => k.endsWith(`|${n}`)).map(([, v]) => v.coincidencia);
  const partes = todos.map((marcada): ParteAjustada => {
    const nome = nomeBase(marcada);
    const antes = Math.round(media(exata(inicio, marcada)));
    const depois = Math.round(media(exata(medido, marcada)));
    const motivo = motivos.get(nome);
    const situacao = feitas.has(nome) ? 'ajustada' : naoAjustaveis.has(nome) || motivo?.startsWith('sem peça') || motivo?.startsWith('nenhuma') ? 'não ajustável' : !motivo && antes >= 90 ? 'já conferia' : 'mantida';
    return { parte: marcada, antes, depois, situacao, ...(feitas.has(nome) || !motivo ? {} : { motivo }) };
  });
  return { familia, partes, mudou: familia !== original, tempos: { medirMs, escolherMs, refazerMs, refeitas } };
}

function falhaNaConferencia(inicio: Placar, medido: Placar, p: Proposta): string | null {
  const ganho = media(daParte(medido, p.nome)) - media(daParte(inicio, p.nome));
  if (ganho < 2) return `refeito, não se confirma o ganho (${Math.round(ganho)} pontos)`;
  for (const k of p.chaves) {
    const ruim = perda(inicio, medido, k);
    if (ruim) return `refeito, piora ${ruim}`;
  }
  return null;
}

function comFamilia(ctx: ActionContext, f: Familia): ReturnType<ActionContext['read']> {
  const lido = ctx.read() as { componentFamilies?: Record<string, Familia> };
  return { ...lido, componentFamilies: { ...lido.componentFamilies, [f.id]: f } } as ReturnType<ActionContext['read']>;
}

function familiaDe(r: ActionResult, antes: Familia): Familia {
  const c = (r.commands ?? []).find((x) => (x as { type?: string }).type === 'upsertFamily') as { family?: Familia } | undefined;
  return c?.family ?? antes;
}

export const ajustarPartesActions: readonly ActionDef[] = [
  {
    id: 'criador.ajustarpartes',
    group: 'content',
    title: { pt: 'Ajustar as partes pelo mapa', en: 'Fit the parts to the map' },
    description: {
      pt: 'Depois de criador.mapear e criador.partes: refaz sozinho, pelo traçado da foto, cada parte que é um recorte (vidro, lente, peça embutida) de um corpo feito por contornos nesta sessão. Só troca o que melhora a parte sem piorar outra; o resto fica e é dito em "partes" com o motivo. "refIds": referências mapeadas (todas, se faltar).',
      en: 'Re-cuts each mapped part that is a surface cut-out, following the traced photo outline; keeps only changes that improve it without worsening others.',
    },
    params: { type: 'object', properties: { familiaId: { type: 'string' }, refIds: { type: 'array' } }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: true,
    async run(ctx, params): Promise<ActionResult> {
      const ids = params.refIds === undefined ? [...mapas.keys()] : textos(params.refIds, 'refIds');
      if (ids.length === 0) throw new ActionError('invalid_params', 'nenhuma referência mapeada: use criador.mapear primeiro');
      const r = await ajustarPartes(ctx, lerFamilia(ctx, params.familiaId).id, ids);
      const result = { partes: r.partes, tempos: r.tempos };
      return r.mudou ? gravar(r.familia, result) : { result: result as unknown as JsonValue };
    },
  },
];
