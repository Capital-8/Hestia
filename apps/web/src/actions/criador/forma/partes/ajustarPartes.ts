/**
 * Ajuste das partes: cada parte que é um recorte sobre a superfície tem o recorte refeito pelo traçado da própria foto
 * (decalque), pela câmera acertada. Só fica o que melhora a parte sem piorar nenhuma outra; a simetria é a do recorte.
 */

import { ActionError, type ActionContext, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import type { Familia } from '@hestia/model';
import { textos, type JsonObject } from '../../../content/common.ts';
import { gravar, lerFamilia } from '../../apoio.ts';
import { corposVistos } from '../conferencia/acao.ts';
import { vistaAjustada } from '../conferencia/camera.ts';
import { corpoContornosActions } from '../acoesCorpoContornos.ts';
import { guardarCorpo, guardarCurva, guardarReferencia, lerCorpo, lerCurva, lerReferencia, mapas, type CorpoGuardado } from '../sessao.ts';
import { pioraDeForma, type Forma } from './forma.ts';
import { casa, medirVista, prepararVista, type VistaPronta } from './conferirPartes.ts';
import { contar, preencher } from './mapa.ts';

/** Coincidência e forma por vista e parte (só o que se mede: vista confiável). */
type Placar = Map<string, { coincidencia: number; forma?: Forma }>;

function placar(f: Familia, vistas: readonly VistaPronta[]): Placar {
  const corpos = corposVistos(f);
  const p: Placar = new Map();
  for (const v of vistas) {
    const m = medirVista(corpos, v);
    if (!m.confiavel) continue;
    for (const parte of m.partes) p.set(`${v.ref.id}|${parte.parte}`, { coincidencia: parte.coincidencia, ...(parte.forma ? { forma: parte.forma } : {}) });
  }
  return p;
}

const daParte = (p: Placar, nome: string): number[] => [...p].filter(([k]) => k.endsWith(`|${nome}`)).map(([, v]) => v.coincidencia);
const media = (v: readonly number[]): number => v.reduce((s, x) => s + x, 0) / (v.length || 1);

/** A média de cada parte nas vistas que a medem. */
const porParte = (p: Placar): Map<string, number> => new Map([...new Set([...p.keys()].map((k) => k.split('|')[1]!))].map((n) => [n, media(daParte(p, n))]));

/**
 * Vale a soma das vistas (a parte sobe ao menos 2 pontos na média e nenhuma outra cai mais de 1), mas a soma não esconde
 * o que piora numa vista só: nenhuma parte perde mais de 3 pontos em vista alguma, nem fica serrilhada, fora do lugar
 * ou encoberta. `inicio` é o móvel antes de qualquer troca, para as perdas não se somarem. Nulo = aceita.
 */
function recusa(inicio: Placar, antes: Placar, depois: Placar, nome: string): string | null {
  const [a, d] = [porParte(antes), porParte(depois)];
  const ganho = (d.get(nome) ?? 0) - (a.get(nome) ?? 0);
  if (ganho < 2) return `o traçado desta vista não melhora a soma das vistas (${ganho >= 0 ? '+' : ''}${Math.round(ganho)} pontos)`;
  const ruins: string[] = [];
  for (const [chave, v] of inicio) {
    const [vista, parte] = chave.split('|') as [string, string];
    const n = depois.get(chave);
    const forma = v.forma && n?.forma ? pioraDeForma(v.forma, n.forma) : null;
    if ((n?.coincidencia ?? 0) < v.coincidencia - 3) ruins.push(`${parte} em ${vista} ${Math.round(v.coincidencia)}→${Math.round(n?.coincidencia ?? 0)}`);
    else if (forma) ruins.push(`${parte} em ${vista}: ${forma}`);
  }
  ruins.push(...[...a].filter(([n, v]) => n !== nome && (d.get(n) ?? 0) < v - 1).map(([n, v]) => `${n} ${Math.round(v)}→${Math.round(d.get(n) ?? 0)}`));
  return ruins.length ? `melhora ${Math.round(ganho)} pontos, mas piora ${ruins.slice(0, 3).join(', ')}` : null;
}

interface Alvo {
  corpo: string;
  guardado: CorpoGuardado;
  recorte: JsonObject;
}

/** Os recortes (de corpos feitos por contornos) que são esta parte. A moldura acompanha o recorte. */
function recortesDe(f: Familia, padroes: readonly string[]): Alvo[] {
  const saida: Alvo[] = [];
  for (const c of f.corpos ?? []) {
    const guardado = lerCorpo(f.id, c.id);
    if (!guardado) continue;
    for (const r of (guardado.spec.recortes ?? []) as JsonObject[]) {
      if (casa(`${c.id}_${String(r.id)}`, padroes) && r.tipo !== 'friso') saida.push({ corpo: c.id, guardado, recorte: r });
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

export async function ajustarPartes(ctx: ActionContext, familiaId: string, refIds: readonly string[]): Promise<{ familia: Familia; partes: ParteAjustada[]; mudou: boolean }> {
  let familia = lerFamilia(ctx, familiaId);
  const recorte = corpoContornosActions.find((a) => a.id === 'criador.recorte')!;
  const iniciais = corposVistos(familia);
  const vistas = refIds.map((id) => {
    const mapa = mapas.get(id);
    if (!mapa) throw new ActionError('not_found', `a referência "${id}" não tem mapa de partes: use criador.mapear`);
    return prepararVista(iniciais, lerReferencia(id), mapa);
  });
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

  const nomes = [...new Set(vistas.flatMap((v) => v.partes.map((p) => p.marca.nome)))];
  let atual = placar(familia, vistas);
  const inicio = atual;
  const partes: ParteAjustada[] = [];
  let mudou = false;
  for (const nome of nomes) {
    const medidas = daParte(inicio, nome);
    const fim = (situacao: ParteAjustada['situacao'], motivo?: string): void => void partes.push({ parte: nome, antes: Math.round(media(medidas)), depois: Math.round(media(daParte(atual, nome))), situacao, ...(motivo ? { motivo } : {}) });
    if (medidas.length === 0 || media(medidas) === 0) {
      fim('não ajustável', medidas.length ? 'sem peça correspondente no modelo' : 'nenhuma vista confiável a mede');
      continue;
    }
    if (media(daParte(atual, nome)) >= 90) {
      fim('já conferia');
      continue;
    }
    const marca = vistas.flatMap((v) => v.partes).find((p) => p.marca.nome === nome)!.marca;
    const alvos = recortesDe(familia, marca.corpos);
    if (alvos.length === 0) {
      fim('não ajustável', 'não é um recorte de corpo feito por contornos nesta sessão (refaça a peça)');
      continue;
    }
    // Da vista que mostra a parte maior e inteira sai o melhor decalque.
    const candidatas = vistas
      .flatMap((v) => v.partes.filter((p) => p.marca.nome === nome && !p.marca.cortada).map((p) => ({ v, area: contar(preencher(p.linha.map(([x, y]) => [x / 2, y / 2]), Math.ceil(v.ref.raster.largura / 2), Math.ceil(v.ref.raster.altura / 2))) / (v.ref.raster.largura * v.ref.raster.altura) })))
      .sort((a, b) => b.area - a.area)
      .slice(0, 2);
    let feito = false;
    const motivos: string[] = [];
    for (const { v } of candidatas) {
      const curva = curvaAcertada(v, nome);
      const guardado = lerCorpo(familia.id, alvos[0]!.corpo)!;
      // Todos os recortes da parte (refletor e lente, por exemplo) seguem o mesmo traçado.
      const novos = alvos.map(({ recorte: r }) => {
        const { pontos: _p, eixo: _e, lado: _l, suave: _s, ...resto } = r;
        return { ...resto, curva };
      });
      const antesFamilia = familia;
      try {
        const r = await recorte.run({ ...ctx, read: () => comFamilia(ctx, familia) }, { familiaId: familia.id, corpo: alvos[0]!.corpo, recortes: novos });
        familia = familiaDe(r, familia);
        const depois = placar(familia, vistas);
        const porque = recusa(inicio, atual, depois, nome);
        if (porque) motivos.push(`${v.ref.id}: ${porque}`);
        else {
          atual = depois;
          feito = mudou = true;
          break;
        }
      } catch (e) {
        if (!(e instanceof ActionError)) throw e;
        motivos.push(`${v.ref.id}: o recorte não cabe (${e.message.replace(/^.*Motivo: /, '').slice(0, 110)})`);
      }
      familia = antesFamilia;
      guardarCorpo(familia.id, alvos[0]!.corpo, guardado);
    }
    fim(feito ? 'ajustada' : 'mantida', feito ? undefined : motivos.join('; ') || 'sem vista inteira para decalcar');
  }
  return { familia, partes, mudou };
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
      const result = { partes: r.partes };
      return r.mudou ? gravar(r.familia, result) : { result: result as unknown as JsonValue };
    },
  },
];
