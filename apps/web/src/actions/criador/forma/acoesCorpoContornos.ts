/** Ações do método 2: corpo a partir dos contornos e recortes que seguem a superfície. */

import { ActionError, type ActionContext, type ActionDef, type ActionResult, type JsonValue, type ParamSchema } from '@hestia/action-api';
import { excluirCorpo, type Familia } from '@hestia/model';
import { objeto, texto, textos, type JsonObject } from '../../content/common.ts';
import { exigir, gravar, lerFamilia, materialValido } from '../apoio.ts';
import { gravarCorpo } from '../corpo.ts';
import { montar, type Montagem } from './montagem.ts';
import { guardarCorpo, lerCorpo } from './sessao.ts';

const ID: ParamSchema = { type: 'string', minLength: 1, maxLength: 48 };
const QUALQUER: ParamSchema = {};
const N: ParamSchema = { type: 'number' };
const MAX_FAMILIA = 3_000_000;

/** Grava a casca e as peças; o que este corpo tinha gerado antes e não saiu agora é apagado. */
export function gravarMontagem(ctx: ActionContext, f: Familia, spec: JsonObject, antes: readonly string[], m: Montagem): { ids: string[]; caixa: unknown } {
  const ids = m.corpos.map((c) => c.id);
  for (const velho of antes) if (!ids.includes(velho) && f.corpos?.some((c) => c.id === velho)) exigir(excluirCorpo(f, velho));
  let caixa: unknown;
  for (const c of m.corpos) {
    const params: JsonObject = { id: c.id, ...(c.material === undefined ? {} : { material: materialValido(ctx, f, c.material) }) };
    const r = gravarCorpo(ctx, f, params, { montada: c.montada, papel: 'corpo' });
    if (c.id === spec.id) caixa = r.caixa;
  }
  return { ids, caixa };
}

/** O erro tem de deixar claro que NADA entrou, nem a peça principal: senão a IA segue como se o corpo existisse. */
function aplicar(ctx: ActionContext, f: Familia, spec: JsonObject, antes: readonly string[]): ActionResult {
  try {
    return gerar(ctx, f, spec, antes);
  } catch (e) {
    if (!(e instanceof ActionError)) throw e;
    const situacao = antes.length ? `o corpo "${String(spec.id)}" continua como estava` : `o corpo "${String(spec.id)}" NÃO foi criado`;
    throw new ActionError(e.code, `nada foi gravado, ${situacao}. Motivo: ${e.message}`, e.details);
  }
}

function gerar(ctx: ActionContext, f: Familia, spec: JsonObject, antes: readonly string[]): ActionResult {
  const m = montar(spec);
  // A família inteira viaja em cada gravação: acima do que o canal aguenta, a conexão cairia.
  const tamanho = JSON.stringify({ ...f, corpos: (f.corpos ?? []).filter((c) => !antes.includes(c.id)) }).length + m.corpos.reduce((s, c) => s + JSON.stringify(c.montada.forma).length, 0);
  if (tamanho > MAX_FAMILIA) {
    throw new ActionError('invalid_params', `o móvel passaria de ${Math.round(tamanho / 1e5) / 10} MB (máximo ${MAX_FAMILIA / 1e6} MB): use "pontosSecao" ou "passo" mais grossos, ou menos recortes`);
  }
  const r = gravarMontagem(ctx, f, spec, antes, m);
  const saida = gravar(f, { corpo: spec.id, caixa: r.caixa, pecas: r.ids.slice(1), triangulos: m.triangulos, ...(m.naoCriados.length ? { atencao: `${m.naoCriados.length} recorte(s) pedido(s) NÃO foram criados: veja naoCriados`, naoCriados: m.naoCriados } : {}), ...(m.avisos.length ? { avisos: m.avisos } : {}) });
  guardarCorpo(f.id, String(spec.id), { spec, ids: r.ids });
  return saida;
}

export const corpoContornosActions: readonly ActionDef[] = [
  {
    id: 'criador.contornos',
    group: 'content',
    title: { pt: 'Corpo curvo pelos contornos', en: 'Curved body from outlines' },
    description: {
      pt: 'Corpo simétrico montado por seções ao longo do comprimento (y). "topo" e "base": [[y, z, 1?]] vistos de lado (ou nome de curva traçada em plano x); "meiaLargura": [[y, x]] visto de cima (ou curva em plano z, com "centroX"); "secoes": [{y, pontos:[[x,z]], suave}] ou [{y, curva}] formas vistas de frente (metade ou inteira; 1 = quina; "suave" arredonda entre os pontos), senão "arredondamento" 0..1. "arredondarFrente"/"arredondarFundo" (mm), "arcos": [{y,z,raio,desde}] recortes de baixo. "recortes": como em criador.recorte. Para carroceria, casco, concha, luminária, sofá moldado.',
      en: 'Symmetric lofted body from side top/base outlines, plan half-width and front sections, with surface cut-outs.',
    },
    params: {
      type: 'object',
      properties: {
        familiaId: ID, id: ID, material: ID, topo: QUALQUER, base: QUALQUER, meiaLargura: QUALQUER, secoes: { type: 'array' }, arredondamento: N, centroX: N,
        arredondarFrente: N, arredondarFundo: N, arcos: { type: 'array' }, espessura: N, passo: N, pontosSecao: N, recortes: { type: 'array' },
      },
      required: ['familiaId', 'id', 'topo', 'base', 'meiaLargura'],
      additionalProperties: false,
    },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const { familiaId: _familia, ...spec } = params;
      return aplicar(ctx, f, spec, lerCorpo(f.id, texto(params.id, 'id'))?.ids ?? []);
    },
  },
  {
    id: 'criador.recorte',
    group: 'content',
    title: { pt: 'Recortes que seguem a superfície', en: 'Cut-outs that follow the surface' },
    description: {
      pt: 'Sobre um corpo de criador.contornos: "recortes": [{id, tipo:"vidro"|"peca"|"vao"|"friso", curva:"nome traçado (na foto ou num plano)" OU pontos:[[a,b]] + eixo:"x"|"y"|"z" + lado:"+"|"-" (+ suave), espelhar:true (repete do outro lado), "moldura": diâmetro (mm) de um friso na borda REAL do recorte ("materialMoldura"), simetrico:true (peça no meio do corpo: espelha a metade mais visível; para-brisa, grade, placa), material}]. vidro = vão com vidro rente; peca = relevo ("saliencia") ou, com "vazar" e "recuo", peça embutida (refletor recuado + lente); vao = só o buraco; friso = filete, vivo ou fresta ("diametro", "fechado"; "face":"frente"|"tras" põe o vivo na borda da ponta do corpo, sem contorno; "recuo" mm da borda, "aberto": true deixa um U sem o trecho de baixo). Mesmo id troca; "remover": [ids de recorte].',
      en: 'Glass, inset parts, holes and trim lines projected onto a lofted body (from a traced curve or points on an axis).',
    },
    params: { type: 'object', properties: { familiaId: ID, corpo: ID, recortes: { type: 'array' }, remover: { type: 'array' } }, required: ['familiaId', 'corpo'], additionalProperties: false },
    headless: true,
    mutates: true,
    run(ctx, params): ActionResult {
      const f = lerFamilia(ctx, params.familiaId);
      const nome = texto(params.corpo, 'corpo');
      const guardado = lerCorpo(f.id, nome);
      if (!guardado) throw new ActionError('not_found', `"${nome}" não foi criado por criador.contornos nesta sessão: recrie-o para recortar`);
      const novos = (Array.isArray(params.recortes) ? params.recortes : []).map((r, i) => objeto(r, `recortes[${i}]`));
      const fora = new Set([...(params.remover === undefined ? [] : textos(params.remover, 'remover')), ...novos.map((r) => String(r.id))]);
      const antigos = (Array.isArray(guardado.spec.recortes) ? (guardado.spec.recortes as JsonObject[]) : []).filter((r) => !fora.has(String(r.id)));
      return aplicar(ctx, f, { ...guardado.spec, recortes: [...antigos, ...novos] as unknown as JsonValue }, guardado.ids);
    },
  },
];
