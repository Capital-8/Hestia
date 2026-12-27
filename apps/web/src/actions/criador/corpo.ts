/**
 * Montagem de um corpo a partir da chamada: forma, rotação, posição pelo canto mínimo (ou encaixe), deformadores,
 * matriz, espelho, vazio e furos. A gravação usa `adicionarCorpo`/`editarCorpo`, as mesmas funções do criador.
 */

import { ActionError, type ActionContext, type JsonValue } from '@hestia/action-api';
import {
  adicionarCorpo,
  criarEspelhoPadrao,
  editarCorpo,
  validarFamilia,
  type Corpo,
  type Familia,
  type PapelCorpo,
} from '@hestia/model';
import { objeto, texto, textos, type JsonObject } from '../content/common.ts';
import { exigir, materialValido } from './apoio.ts';
import { resolverEncaixe } from './encaixe.ts';
import { comoTexto, type FormaMontada, type Vec } from './formas.ts';
import { limitesDoCorpo } from './geometria.ts';

const t = (n: number): string => String(Math.round(n * 1000) / 1000);

function vetor(valor: JsonValue | undefined, campo: string): (number | string)[] {
  if (!Array.isArray(valor) || valor.length !== 3 || !valor.every((v) => typeof v === 'number' || typeof v === 'string')) {
    throw new ActionError('invalid_params', `"${campo}" deve ser [x, y, z] em mm (número ou fórmula)`);
  }
  return valor as (number | string)[];
}

export interface PedidoCorpo {
  montada: FormaMontada;
  papel: PapelCorpo;
}

export function gravarCorpo(ctx: ActionContext, f: Familia, params: JsonObject, pedido: PedidoCorpo): Record<string, unknown> {
  const id = texto(params.id, 'id');
  const existente = f.corpos?.find((c) => c.id === id);
  const { montada } = pedido;
  const rotacao = params.rotacao === undefined ? montada.rotacao : (vetor(params.rotacao, 'rotacao').map(Number) as Vec);
  const corpo: Corpo = {
    id,
    nome: typeof params.nome === 'string' ? params.nome : (existente?.nome ?? id),
    papel: pedido.papel,
    forma: montada.forma,
    quadro: { origem: ['0', '0', '0'], ...(rotacao?.some((v) => v !== 0) ? { rotacao: [t(rotacao[0]), t(rotacao[1]), t(rotacao[2])] } : {}) },
  };
  if (params.material !== undefined) corpo.material = materialValido(ctx, f, params.material);
  else if (existente?.material) corpo.material = existente.material;
  if (params.deformar !== undefined) corpo.deformar = comoTexto(params.deformar) as unknown as NonNullable<Corpo['deformar']>;
  if (params.matriz !== undefined) corpo.matriz = comoTexto(params.matriz) as unknown as NonNullable<Corpo['matriz']>;
  if (params.espelho !== undefined) {
    const e = objeto(params.espelho, 'espelho');
    const eixo = e.eixo === 'y' || e.eixo === 'z' ? e.eixo : 'x';
    corpo.espelho = { ...criarEspelhoPadrao(eixo), ...(comoTexto(e) as object) };
  }
  if (params.vazio === true) corpo.vazio = true;
  if (params.furar !== undefined) corpo.furar = textos(params.furar, 'furar');
  if (typeof params.quando === 'string') corpo.quando = params.quando;

  // Erro de formato antes de medir: a mensagem diz o campo.
  const formato = validarFamilia({ ...f, pecas: [], aninhados: [], ferragens: [], corpos: [{ ...corpo, furar: undefined }] as Corpo[] })
    .filter((p) => p.nivel === 'erro' && p.onde.startsWith('corpos'));
  if (formato.length > 0) {
    throw new ActionError('invalid_params', `"${id}" tem erro: ${formato.slice(0, 5).map((p) => `${p.mensagem} (${p.onde.replace(/^corpos\[[^\]]*\]\./, '')})`).join('; ')}. Veja um exemplo válido em criador.guia.`);
  }

  // Posição: o número é o canto MÍNIMO da caixa do corpo (não o centro do perfil), para a IA pensar em caixas.
  const medido = limitesDoCorpo(f, corpo);
  if (!medido.limites) {
    throw new ActionError('invalid_params', `a forma de "${id}" não gera volume: ${medido.erros.join('; ') || 'confira medidas maiores que zero e o contorno sem cruzamentos'}`);
  }
  const { min, max } = medido.limites;
  const tamanho = max.map((v, d) => v - min[d]!) as Vec;
  const semLugar = params.posicao === undefined && params.encaixe === undefined;
  if (semLugar && montada.exigePosicao) {
    throw new ActionError('invalid_params', `"${id}": diga onde fica com "posicao": [x,y,z] (canto mínimo) ou "encaixe"`);
  }
  let origem: string[];
  if (semLugar) {
    origem = (montada.origem ?? [0, 0, 0]).map(t);
  } else {
    const dado = params.posicao === undefined ? [0, 0, 0] : vetor(params.posicao, 'posicao');
    const numeros = dado.map((v) => (typeof v === 'number' ? v : 0)) as Vec;
    const alvo = params.encaixe === undefined ? numeros : resolverEncaixe(f, params.encaixe, tamanho, numeros);
    origem = alvo.map((v, d) => {
      const formula = dado[d];
      // Fórmula em `posicao` continua paramétrica: só soma a folga entre a origem da forma e o canto mínimo.
      return typeof formula === 'string' ? `(${formula}) + ${t(-min[d]!)}` : t(v - min[d]!);
    });
  }
  corpo.quadro.origem = origem as [string, string, string];

  if (existente) {
    const limpo: Partial<Corpo> = {};
    for (const k of Object.keys(existente) as (keyof Corpo)[]) if (!(k in corpo)) (limpo as Record<string, unknown>)[k] = undefined;
    const patch: Partial<Corpo> = { ...limpo, ...corpo };
    delete patch.id;
    exigir(editarCorpo(f, id, patch));
  } else {
    exigir(adicionarCorpo(f, corpo), 'Corrija os campos citados e repita a chamada.');
  }
  const canto = semLugar ? min.map((v, d) => v + Number(origem[d])) : origem.map((v, d) => Number(v) + min[d]!);
  return { id, substituiu: existente !== undefined, caixa: { canto: canto.map((v) => Math.round(v)), tamanho: tamanho.map((v) => Math.round(v)) } };
}
