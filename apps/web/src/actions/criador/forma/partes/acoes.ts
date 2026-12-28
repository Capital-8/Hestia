/** Ações do mapa de partes: `criador.mapear` (marcar e conferir as marcas) e `criador.partes` (medir o móvel). */

import { ActionError, type ActionDef, type ActionResult, type JsonValue } from '@hestia/action-api';
import { numeroOpcional, objeto, texto, textos } from '../../../content/common.ts';
import { lerFamilia } from '../../apoio.ts';
import { corposVistos } from '../conferencia/acao.ts';
import { codificar, guardarCurva, lerReferencia, mapas } from '../sessao.ts';
import { avisosDeVersao } from './versao.ts';
import { faltamVistas } from './cobertura.ts';
import { grade } from '../desenho.ts';
import { incoerencias, pecaDisputada } from './incoerencia.ts';
import { prepararJuntas } from './camerasJuntas.ts';
import { medirVista } from './conferirPartes.ts';
import { corDaParte, pintarMapa, pintarModelo } from './desenhoMapa.ts';
import { avisosDe, regioes, type Mapa, type Marcacao } from './mapa.ts';

function marcacao(bruto: JsonValue, campo: string): Marcacao {
  const o = objeto(bruto, campo);
  const nome = texto(o.nome, `${campo}.nome`);
  const pontos = o.pontos;
  if (!Array.isArray(pontos) || pontos.length < 3 || pontos.length > 64 || !pontos.every((p) => Array.isArray(p) && p.length >= 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v)))) {
    throw new ActionError('invalid_params', `parte "${nome}": "pontos" precisa de 3 a 64 pontos [u, v] em volta da região`);
  }
  const faixa = numeroOpcional(o.faixa, `${campo}.faixa`);
  return {
    nome,
    pontos: pontos as number[][],
    corpos: o.corpo === undefined ? [] : Array.isArray(o.corpo) ? textos(o.corpo, `${campo}.corpo`) : [texto(o.corpo, `${campo}.corpo`)],
    ...(faixa === undefined ? {} : { faixa: Math.max(2, Math.min(40, faixa)) }),
    ...(o.livre === true ? { livre: true } : {}),
    ...(o.firme === true ? { firme: true } : {}),
    ...(o.cortada === true ? { cortada: true } : {}),
  };
}

export const partesActions: readonly ActionDef[] = [
  {
    id: 'criador.mapear',
    group: 'query',
    title: { pt: 'Mapear as partes na foto', en: 'Map the parts on the photo' },
    description: {
      pt: 'Divide o objeto da referência em partes com nome (os nomes são seus e valem para qualquer objeto), para medir a proporção de cada uma. 1ª chamada: "contorno" (pontos em volta do objeto inteiro) e "partes" [{nome, pontos:[[u,v],…] em volta da região (6 a 16; 1 no terceiro número = quina), corpo:"id do corpo" ou "prefixo*" (ou lista), firme: true em roda ou pé, livre: true se a borda não se vê, cortada: true se algo esconde um pedaço dela (roda atrás do meio-fio): aí o tamanho não é cobrado}]. O que sobra sem nome (lataria, casco) pode ficar sem parte. Exemplo, numa cadeira: partes:[{nome:"assento", pontos:[[212,340],[388,338],[402,366],[200,368]], corpo:"assento"}, {nome:"encosto", pontos:[...], corpo:"enc*"}, {nome:"pé direito", pontos:[...], corpo:"pe1", firme:true}]. O traçado se prende à borda da foto e partes vizinhas dividem a mesma linha (marque primeiro a que manda na linha). Devolve a foto com as partes coloridas e nomeadas e "avisos" (sem borda clara, partes que se cruzam, sobra sem nome): OLHE a imagem e corrija antes de ajustar, chamando de novo só com a parte errada (as outras ficam). "remover": ["nome"]. "versao": ano, mercado e acabamento do objeto desta foto (procure um conjunto de fotos da mesma versão). "divergem": nomes das partes que nesta foto são diferentes da foto principal delas; elas não contam aqui.',
      en: 'Splits the object in the reference photo into named parts from a few points; returns the overlaid image and warnings. Calling again with one part replaces only that part.',
    },
    params: {
      type: 'object',
      properties: { refId: { type: 'string' }, contorno: { type: 'array' }, partes: { type: 'array', maxItems: 40 }, remover: { type: 'array' }, versao: { type: 'string', maxLength: 120 }, divergem: { type: 'array' } },
      required: ['refId'],
      additionalProperties: false,
    },
    headless: true,
    mutates: false,
    async run(_ctx, params): Promise<ActionResult> {
      const ref = lerReferencia(texto(params.refId, 'refId'));
      const antes = mapas.get(ref.id);
      const contorno = params.contorno === undefined ? antes?.contorno : marcacao({ nome: 'contorno', pontos: params.contorno }, 'contorno');
      if (!contorno) throw new ActionError('invalid_params', 'na primeira chamada mande "contorno": pontos em volta do objeto inteiro');
      const versao = params.versao === undefined ? antes?.versao : texto(params.versao, 'versao');
      const divergem = params.divergem === undefined ? antes?.divergem : textos(params.divergem, 'divergem');
      const mapa: Mapa = { contorno, partes: new Map(antes?.partes), ...(versao ? { versao } : {}), ...(divergem ? { divergem } : {}) };
      for (const nome of params.remover === undefined ? [] : textos(params.remover, 'remover')) mapa.partes.delete(nome);
      for (const [i, bruto] of (Array.isArray(params.partes) ? params.partes : []).entries()) {
        const m = marcacao(bruto, `partes[${i}]`);
        mapa.partes.set(m.nome, m);
      }
      const erros = incoerencias(contorno, [...mapa.partes.values()], ref.raster.largura, ref.raster.altura);
      if (erros.length) throw new ActionError('invalid_params', `marcas incoerentes, nada foi guardado: ${erros.join('; ')}. Abra a grade com criador.referencia {refId:"${ref.id}", grade:true} e marque de novo`);
      const r = regioes(ref, mapa);
      mapas.set(ref.id, mapa);
      // As linhas também ficam como curvas, para as outras ações usarem pelo nome.
      for (const p of [r.contorno, ...r.partes]) guardarCurva({ id: `${ref.id}/${p.marca.nome}`, refId: ref.id, px: p.linha, fechada: true });
      const { raster, rotulos } = pintarMapa(ref.raster, r.contorno, r.partes);
      grade(raster, rotulos);
      return {
        result: {
          partes: r.partes.map((p, i) => ({ nome: p.marca.nome, cor: corDaParte(i).nome, curva: `${ref.id}/${p.marca.nome}`, borda: Math.round(p.apoio * 100) })),
          contorno: `${ref.id}/contorno`,
          avisos: [...avisosDe(r.contorno, r.partes, ref.raster.largura, ref.raster.altura), ...avisosDeVersao([...mapas]).map((aviso) => ({ aviso }))],
          ...(await codificar(raster, rotulos)),
        } as unknown as JsonValue,
      };
    },
  },
  {
    id: 'criador.partes',
    group: 'query',
    title: { pt: 'Conferir a proporção de cada parte', en: 'Check the proportion of each part' },
    description: {
      pt: 'Para cada referência mapeada com criador.mapear, desenha o móvel pela mesma câmera e compara parte por parte: coincidência da área, largura e altura (em % da foto e em relação ao todo), posição e linha mais distante (mm). "texto" lista do pior para o melhor ("vidro traseiro: 12% curto, 40 mm à frente"); "semParte" são corpos visíveis que o mapa não cita. A última linha de "texto" diz quando falta uma foto para decidir a largura de alguma parte. Meta por parte: coincidência ≥ 85% e medidas a até 5%. "refIds": quais referências (todas as mapeadas, se faltar). "mostrar": "refId" devolve o modelo daquela vista com as peças na cor da parte e o traçado da foto por cima.',
      en: 'Compares each mapped part of the model with the photo through the same camera: overlap, size, position and boundary distance.',
    },
    params: { type: 'object', properties: { familiaId: { type: 'string' }, refIds: { type: 'array' }, mostrar: { type: 'string' } }, required: ['familiaId'], additionalProperties: false },
    headless: true,
    mutates: false,
    async run(ctx, params): Promise<ActionResult> {
      const corpos = corposVistos(lerFamilia(ctx, params.familiaId));
      const ids = params.refIds === undefined ? [...mapas.keys()] : textos(params.refIds, 'refIds');
      if (ids.length === 0) throw new ActionError('invalid_params', 'nenhuma referência mapeada: use criador.mapear primeiro');
      const disputa = pecaDisputada(corpos, ids.flatMap((id) => (mapas.has(id) ? [[...mapas.get(id)!.partes.values()]] : [])));
      const itens = ids.map((id) => {
        const mapa = mapas.get(id);
        if (!mapa) throw new ActionError('not_found', `a referência "${id}" não tem mapa de partes: use criador.mapear`);
        return { ref: lerReferencia(id), mapa };
      });
      const { vistas: prontas, conjunto } = prepararJuntas(corpos, itens);
      const vistas = prontas.map((p) => medirVista(corpos, p));
      const resumo = vistas.map((v) => `${v.refId}${v.confiavel ? '' : ' (câmera NÃO confiável)'}: ${v.partes.map((p) => p.texto).join('; ')}`);
      const vista = vistas.find((v) => v.refId === params.mostrar);
      const desenho = vista && pintarModelo(vista.desenho.quadro, corpos.map((c) => c.id), vista.desenho.contorno, vista.desenho.partes);
      const faltam = [...(disputa ? [disputa] : []), ...avisosDeVersao(ids.map((id) => [id, mapas.get(id)!] as const)), ...faltamVistas(prontas)];
      return { result: { texto: [...resumo, ...faltam], vistas: vistas.map(({ desenho: _, ...v }) => v), ...(conjunto ? { camerasJuntas: conjunto } : {}), ...(desenho ? await codificar(desenho.raster, desenho.rotulos) : {}) } as unknown as JsonValue };
    },
  },
];
