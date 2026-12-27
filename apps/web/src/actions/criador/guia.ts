/** Guia curto do formato para a IA. Só entra na conversa quando o pedido é de móvel (consulta `criador.guia`). */

import type { ActionDef, ActionResult } from '@hestia/action-api';

export const GUIA_MOVEL = `MÓVEL OU EQUIPAMENTO NO CRIADOR (mm; x = largura, y = profundidade com a frente em y=0, z = altura)
Ordem: criador.criar, montar, criador.conferir (corrija os avisos), olhar com a captura {kind:"movel",familiaId,vista}.
"posicao" é sempre o canto MÍNIMO da caixa do corpo. Materiais: ids de material.listar. O veio da madeira segue o maior comprimento.

CRIAR: criador.criar {tipo:"mesa",nome:"Mesa",largura:1600,altura:750,profundidade:900}
CAIXA DE MADEIRA (armários): criador.dividir {vaoId:"raiz",eixo:"x",partes:2}; criador.preencher {vaoId:"<id>",tipo:"gavetas",quantidade:4}; criador.caixa {rodape:{tipo:"sapata",altura:80,sapataLados:["frente","fundo","esquerda","direita"]}}
FORMAS (criador.corpo {id,forma,material,posicao}):
  caixa {tipo:"caixa",tamanho:[1600,900,30],raio:60,boleado:8}
  macia (cantos redondos, topo cheio) {tipo:"macia",tamanho:[220,900,380],raio:45,abaulamento:15}
  torneado (pontos [raio,z]) {tipo:"torneado",pontos:[[20,0],[30,200],[18,400]],suave:true}
  barra/tubo {tipo:"barra",pontos:[[0,0,0],[0,0,700]],diametro:40,diametroFim:25}; "suave":true curva o percurso
  contorno extrudado {tipo:"contorno",eixo:"x",pontos:[[0,0],[200,0],[150,300]],comprimento:900,suave:true}; terceiro número 1 no ponto = quina
  casca (grade linhas x colunas de [x,y,z]) {tipo:"casca",grade:[...],espessura:12}
REPETIR: "matriz":{tipo:"linear",quantidade:4,passo:[150,0,0]}; "espelho":{eixo:"x"}
ESTOFADO: criador.estofado {id,tamanho:[800,700,180],posicao,material,opcoes:{pressao:40,vivo:true,raioCanto:60}}
ENCAIXAR: "encaixe":{ref:"tampo",x:"centro",z:"antes",folga:0}. Em superfície curva: criador.superficie {ref:"concha",lado:"baixo",pontos:[[200,200]]} e posicione pela altura devolvida.
MONTAGEM REAL: toda peça precisa prender em outra (entrar 2 mm ou mais no coxim, suporte ou flange); nada apoiado num canto só; partes móveis terminam dentro do corpo, com eixo preso.`;

export const guiaActions: readonly ActionDef[] = [
  {
    id: 'criador.guia',
    group: 'query',
    title: { pt: 'Guia de móveis para a IA', en: 'Furniture guide for the AI' },
    description: { pt: 'Leia antes de criar ou alterar um móvel ou equipamento: formato, um exemplo por grupo e regras de montagem.', en: 'Read before creating or changing furniture or appliances.' },
    params: { type: 'object', properties: {}, additionalProperties: false },
    headless: true,
    mutates: false,
    run(): ActionResult {
      return { result: { guia: GUIA_MOVEL } };
    },
  },
];
