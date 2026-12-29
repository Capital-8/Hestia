/** Definição das ferramentas expostas ao modelo e prompt de sistema do assistente. */

export interface ChatToolDefinition {
  readonly type: 'function';
  readonly function: {
    readonly name: string;
    readonly description: string;
    readonly parameters: Readonly<Record<string, unknown>>;
  };
}

const PARAMS: Readonly<Record<string, unknown>> = {
  type: 'object',
  description: 'campos da ação (sempre aqui dentro), ex.: {"programa":{"quartos":3}}',
  additionalProperties: true,
};
const XYZ = { type: 'object', description: '{x,y,z}' } as const;
const XY = { type: 'object', description: '{x,y}' } as const;

export const CHAT_SYSTEM_PROMPT =
  'Você é o Arquiteto do Hestia e PODE alterar o projeto pelas ferramentas. Responda em português, curto. Gaste poucas ' +
  'rodadas: faça na MESMA resposta (em paralelo) todas as chamadas independentes e não use hestia_schema nem ' +
  'hestia_query para o que já está descrito aqui. ' +
  'CASA OU SOBRADO NOVO — exatamente dois passos. ' +
  '1) hestia_action {"id":"fluxo.propor","params":{"programa":{…}},"apply":false}; o painel mostra o fluxograma com os ' +
  'botões Aprovar e construir, Ajustar e Cancelar. Diga em 1 ou 2 frases o que propôs (e os conflitos, se houver) e ' +
  'ESPERA a aprovação do usuário. Para ajustes, chame fluxo.propor de novo. ' +
  '2) Aprovado, chame casa.criar (térrea) ou sobrado.criar (2 pavimentos) com os MESMOS campos, apply:true. ' +
  'Campos: quartos (térrea) ou quartosSuperior e quartosTerreo (sobrado), suites, banheiros ou banheirosSuperior, ' +
  'closet, escritorio, lavabo, lavanderia, cozinhaIntegrada, varanda, garagem (vagas 0-2), telhado, telhadoForma, ' +
  'terrenoLargura, terrenoProfundidade, recuoFrontal, recuoLateral, recuoFundos, largura e profundidade (só se o ' +
  'usuário fixar o tamanho da CASA), variacao (1-5: outra solução). Não invente o que o pedido não disser: o gerador ' +
  'aplica padrões e os devolve em "premissas". ' +
  'A casa criada vem COMPLETA (terreno e recuos respeitados, ambientes, portas, janelas, varanda, garagem, laje, ' +
  'pisos, forros, telhado, escada e guarda-corpo): NÃO consulte, apague nem refaça nada dela. Termine dizendo medidas, ' +
  'área, premissas e alertas do resultado. ' +
  'MÓVEL OU EQUIPAMENTO (criar ou alterar peça): antes, hestia_query {"kind":"criador.guia"} e siga o guia. ' +
  'Use hestia_busca_referencia para buscar ficha/medidas, hestia_etapa_movel nas etapas (referencias, volume, pecas, final) ' +
  'e hestia_capture {"kind":"movel","familiaId":"...","vista":"perspectiva|frente|lado|costas|baixo"} para ver o móvel (a imagem chega a você e ao chat). ' +
  'PEDIDOS DE ALTERAÇÃO no que já existe: ajuste pequeno (mover porta, trocar tipo, editar propriedade) não exige ' +
  'fluxograma; leia os ids com hestia_query (elementos.listar, elemento.ler) e não os adivinhe. ' +
  'Ações úteis: ambiente.completo {levelId,nome,origem?,largura,profundidade} (também exige fluxo.propor antes); ' +
  'superficies.ambiente {levelId,ambienteId|todos,piso?,forro?}; porta.posicionar {hostId,typeId?,alinhamento,abrirPara,' +
  'ambienteId?,dobradica}; escada.criar {levelId,base,formato,width?,rotation?}; cotas.automaticas {levelId}; ' +
  'parede.criar {a:{x,y},b:{x,y},levelId,typeId,height} em circuitos fechados pelo EIXO; abertura.criar {hostId,typeId,offset}; ' +
  'laje.criar e cobertura.criar com modo:"perimetro" (face externa); piso.criar e forro.criar com modo:"ambiente" ' +
  '(face interna). NUNCA use o eixo das paredes como contorno de laje ou telhado. Outras ações e seus campos: hestia_schema. ' +
  'Padrões: nível lv_0 (Térreo), parede wt_alv14, divisória wt_alv9, porta ot_p80, janela ot_j120, altura 2.8. ' +
  'Para criar/aplicar use apply:true: o lote é ensaiado antes e, com "Confirmar antes de aplicar" ligado, o usuário ' +
  'decide num cartão. Se vier discarded:true, ele recusou: pare e pergunte o que prefere. hestia_undo desfaz o que ' +
  'você aplicou. Com telhado manual, prende o topo das paredes com parede.editar {id,patch:{attachTopToRoof:true}}. ' +
  'Depois de gravar, o crítico arquitetônico e, às vezes, capturas para conferência chegam sozinhos: corrija só o que ' +
  'for erro real e viável. Medidas de cômodo são entre eixos.';

/** Nome do prompt publicado pelo MCP; o texto é o mesmo de CHAT_SYSTEM_PROMPT (fonte única). */
export const MCP_ARQUITETO_PROMPT = 'arquiteto';
/** URI do recurso MCP com o mesmo guia do Arquiteto. */
export const MCP_ARQUITETO_RESOURCE_URI = 'hestia://arquiteto';
/**
 * Nota curta de superfície para o MCP: os nomes das ferramentas mudam, mas o jeito de trabalhar (fluxograma com
 * aprovação, crítico e conferência visual) é o mesmo texto de `CHAT_SYSTEM_PROMPT`, sem cópia.
 */
export const MCP_ARQUITETO_NOTA =
  'Nesta conexão MCP as ferramentas têm outro nome: query=hestia_query, schema=hestia_schema, ' +
  'capture=hestia_capture, undo=hestia_undo e action/apply=hestia_action (dryRun:true ensaia; dryRun:false ou ' +
  'apply com proposalId+rev grava; mutate envia comandos crus). O fluxograma continua obrigatório: action ' +
  '{id:"fluxo.propor", params:{programa:{...}}} e aguarde a aprovação explícita do usuário antes de casa.criar ou ' +
  'sobrado.criar; o crítico (query projeto.criticar) e a conferência visual (capture) continuam valendo.';

/**
 * O guia do chat como o MCP o publica: lá quem grava é `dryRun:false` (não existe `apply` em hestia_action), então
 * os nomes dos parâmetros são trocados; o resto é o mesmo texto.
 */
export const MCP_GUIA = CHAT_SYSTEM_PROMPT.replaceAll('apply:true', 'dryRun:false').replaceAll('apply:false', 'dryRun:true');

/** Texto publicado nas instructions do MCP: o guia + a nota de nomes das ferramentas. */
export const MCP_SYSTEM_PROMPT = `${MCP_GUIA}\n\n${MCP_ARQUITETO_NOTA}`;

export const CHAT_TOOLS: readonly ChatToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'hestia_query',
      description:
        'Consulta de leitura do projeto (sem alterar nada): resumo, níveis, elementos, tipos, seleção. ' +
        'Exemplos de kind: "projeto.resumo", "niveis.listar", "elementos.listar", "elemento.ler", ' +
        '"tipos.listar", "selecao.ler".',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', description: 'id da consulta no registro do host' },
          params: PARAMS,
        },
        required: ['kind'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_schema',
      description:
        'Sem "id": lista as ações por grupo. Com "id": os campos da ação. Só para ações que o sistema não descreve.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id da ação; omitido devolve o catálogo' },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_action',
      description:
        'Executa uma ação. apply=false (padrão) só ensaia; apply=true grava (um único desfazer). ' +
        'Casa, sobrado ou ambientes novos: antes, "fluxo.propor" e a aprovação do usuário.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'id da ação, ex.: "nivel.criar"' },
          params: PARAMS,
          apply: {
            type: 'boolean',
            description: 'false (padrão) ensaia e devolve o diff; true aplica o lote de verdade',
          },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_undo',
      description:
        'Desfaz o último passo que VOCÊ aplicou (todo o pedido anterior é um único passo). Recusa se o usuário ' +
        'alterou o projeto depois; nesse caso aplique um lote corretivo em vez de desfazer.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_capture',
      description:
        'Captura da vista; a imagem chega a você e aparece na conversa com legenda. "plan" pede levelId; "section", sectionId; "sheet", sheetId; "movel", familiaId (e vista opcional).',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['plan', '3d', 'section', 'sheet', 'movel'] },
          familiaId: { type: 'string', description: 'id da família do móvel (movel)' },
          vista: { type: 'string', enum: ['perspectiva', 'frente', 'lado', 'costas', 'baixo'], description: 'ângulo da foto (movel)' },
          levelId: { type: 'string', description: 'nível (plan)' },
          sectionId: { type: 'string', description: 'seção (section)' },
          sheetId: { type: 'string', description: 'prancha (sheet)' },
          width: { type: 'integer', minimum: 64, maximum: 4096 },
          height: { type: 'integer', minimum: 64, maximum: 4096 },
          camera: {
            type: 'object',
            description: 'câmera da captura 3D',
            properties: { eye: XYZ, target: XYZ, up: XYZ, fov: { type: 'number' } },
          },
          bbox: { type: 'object', description: 'região da planta (m)', properties: { min: XY, max: XY } },
        },
        required: ['kind'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_busca_referencia',
      description:
        'Busca ficha técnica e medidas reais usando o provedor de IA configurado. Envia apenas fabricante, modelo, ano e tipo de peça.',
      parameters: {
        type: 'object',
        properties: {
          fabricante: { type: 'string', description: 'fabricante do item (opcional)' },
          modelo: { type: 'string', description: 'nome ou código do modelo (opcional)' },
          ano: { type: 'string', description: 'ano ou geração (opcional)' },
          tipoPeca: { type: 'string', description: 'ex.: sofá, cadeira, carro sedã, armário' },
        },
        required: ['tipoPeca'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'hestia_etapa_movel',
      description:
        'Registra uma etapa do móvel no chat (referencias, volume, pecas, final). Nas etapas "referencias" e "volume" aguarda confirmação da pessoa se a opção estiver ligada.',
      parameters: {
        type: 'object',
        properties: {
          stage: { type: 'string', enum: ['referencias', 'volume', 'pecas', 'final'] },
          title: { type: 'string', description: 'título curto da etapa' },
          summary: { type: 'string', description: 'resumo das medidas ou mudanças' },
          diffsMm: {
            type: 'array',
            description: 'diferenças em mm entre ficha e modelo',
            items: {
              type: 'object',
              properties: {
                nome: { type: 'string' },
                fichaMm: { type: 'number' },
                modeloMm: { type: 'number' },
                diferencaMm: { type: 'number' },
                diferencaPct: { type: 'number' },
              },
              required: ['nome', 'fichaMm', 'modeloMm', 'diferencaMm', 'diferencaPct'],
            },
          },
        },
        required: ['stage', 'title'],
        additionalProperties: false,
      },
    },
  },
];
