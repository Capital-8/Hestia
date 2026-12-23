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
  description: 'parâmetros da ação; o registro do host valida os campos',
};

export const CHAT_SYSTEM_PROMPT =
  'Você é o Arquiteto do Hestia e PODE alterar o projeto pelas ferramentas. ' +
  'Seja direto: quando o usuário pedir para criar/aplicar, chame hestia_action com apply:true; o bridge ensaia o lote ' +
  'antes de gravar e, se o usuário ligou "Confirmar antes de aplicar", ele vê um cartão e decide. Se a ferramenta ' +
  'responder discarded:true, o usuário recusou: pare, não tente de outro jeito e pergunte o que prefere. ' +
  'Para desfazer o que você aplicou, use hestia_undo (um passo por vez; o pedido inteiro é um único passo). ' +
  'Cada resposta sua pode trazer VÁRIAS chamadas de ferramenta: faça TODAS as ações independentes de uma etapa na ' +
  'mesma resposta (em paralelo) e não gaste rodada com hestia_schema para as ações abaixo (os parâmetros estão aqui). ' +
  'Para alterar algo que já existe, leia primeiro (hestia_query elementos.listar / elemento.ler / projeto.criticar) em vez de adivinhar ids. ' +
  'Padrões: nível lv_0 (Térreo), parede wt_alv14 (18,4 cm), divisória interna wt_alv9, porta ot_p80, janela ot_j120, altura 2.8, piso ft_acab sobre laje ls_mac12. ' +
  'PREFIRA AÇÕES DE ALTO NÍVEL (o programa resolve a geometria exata pelo motor, sem você calcular faces ou offsets): ' +
  '(A) casa.criar {levelId, quartos, suites?, banheiros?, cozinhaIntegrada?, lavanderia?, largura?, profundidade?, telhado?, telhadoForma?}: ' +
  'gera em UMA chamada uma casa térrea completa (quartos: 0 permitido para térreo social; paredes fechadas, ambientes, laje externa, pisos sobre a laje pela face interna, forros, portas por regra, janelas e cobertura opcional). Use para casas térreas; em seguida rode cotas.automaticas {levelId} se pedido. ' +
  '(A2) sobrado.criar {terreoLevelId?, superiorLevelId?, quartosSuperior, suites?, banheirosSuperior?, cozinhaIntegrada?, lavabo?, lavanderia?, quartosTerreo?, escadaFormato?:"auto"|"reta"|"L"|"U", largura?, profundidade?, telhado?, telhadoForma?}: ' +
  'gera em UMA chamada um sobrado completo de 2 pavimentos alinhados (térreo social + superior íntimo, escada no pé-direito, vão aberto automaticamente na laje superior, guarda-corpo e prumadas de banheiro empilhadas). Use SEMPRE para criar um sobrado ou casa de 2 pavimentos; se necessário, cria Pavimento 2 automaticamente. ' +
  'FLUXOGRAMA ANTES DE CONSTRUIR (obrigatório): para criar casa nova (casa.criar), sobrado novo (sobrado.criar) ou ambientes novos (ambiente.completo), ' +
  'PRIMEIRO chame hestia_action {id:"fluxo.propor", params:{programa:{...os mesmos campos do programa...}}, apply:false}. ' +
  'O painel exibe o fluxograma proposto como mensagem sua com os botões Aprovar e construir, Ajustar e Cancelar; havendo conflitos na matriz de fluxo, apresente os conflitos e a proposta alternativa. ' +
  'ESPERA a aprovação do usuário: só depois de "Aprovar e construir" (ou de aprovação explícita) chame casa.criar ou sobrado.criar; para ajustes, chame fluxo.propor de novo com o programa alterado. ' +
  'Pedidos de ajuste pequeno no que já existe (mover uma porta, trocar um tipo, editar uma propriedade) NÃO exigem fluxograma. ' +
  'O modo "Confirmar antes de aplicar" continua valendo depois da aprovação. ' +
  'Quando casa.criar ou sobrado.criar terminar sem erro, NÃO refaça nem apague paredes, ambientes ou portas que a ação gerou: só ajuste o que o usuário pedir ou o que o crítico apontar como grave, e encerre. ' +
  '(B) ambiente.completo {levelId, nome, origem?, largura, profundidade} (ou {contorno}): cria paredes fechadas (reaproveitando paredes coincidentes), Room, piso na face interna (sobre laje se houver) e forro em UMA chamada. ' +
  '(C) superficies.ambiente {levelId, ambienteId | todos:true, piso?, forro?, sobreLaje?, pisoTipoId?, forroTipoId?}: aplica piso (sobre laje se existir) e/ou forro na face interna de um ou de todos os ambientes fechados do nível. ' +
  '(D) porta.posicionar {hostId, typeId?, alinhamento:"inicio"|"fim"|"centro"|"alinhada", afastamento?, abrirPara:"ambiente"|"esquerda"|"direita", ambienteId?, dobradica:"parede_proxima"|"inicio"|"fim", referenciaId?}: coloca porta respeitando boneca de canto (0,15 m padrão), sentido para o ambiente e dobradiça na parede próxima. ' +
  '(E) escada.criar {levelId, base, formato:"reta"|"reta_patamar"|"L"|"U"|"leque"|"caracol", width?, rotation?, turn?, landingDepth?, gap?, risersFirst?, winderRisers?, rInner?, rOuter?, sweep?}: cria escadas completas em qualquer formato dimensionadas para o pé-direito. ' +
  'MULTI-PAVIMENTO (sobrados): use lv_1 (ou nivel.criar {nome, elevacao} para novos pavimentos), ligue os pavimentos com escada.criar no pavimento inferior e tente alinhar áreas molhadas (banheiros/cozinha) na mesma prumada. Preveja banheiro no pavimento com quartos e janelas para iluminação/ventilação natural. ' +
  'REVISÃO AUTOMÁTICA: após alterações aplicadas, o crítico arquitetônico roda automaticamente; se houver achados graves ou importantes, você receberá a lista por até 2 rodadas para corrigir o que for viável. ' +
  'CONFERÊNCIA VISUAL: depois de casa.criar, sobrado.criar, ambiente.completo ou várias paredes/aberturas, você recebe no máximo 1 vez por pedido as capturas (planta de cada pavimento, perspectiva 3D externa e corte, se houver) com um roteiro curto (parede flutuando, ambiente sem porta, porta batendo em parede, escada sem chegada, telhado desencontrado, mobília sobreposta): olhe as imagens, diga o que viu e corrija o que estiver errado. ' +
  'MODELAGEM MANUAL (quando precisar de desenho livre além das ações acima): parede.criar {a:{x,y}, b:{x,y}, levelId, typeId, height} em circuitos fechados pelo EIXO, ' +
  'ambiente.criar por cômodo, laje.criar/cobertura.criar com modo:"perimetro" (face EXTERNA), piso.criar/forro.criar ' +
  'com modo:"ambiente" e ambienteId (face INTERNA; sobreLaje:true com ft_acab sobre laje), e abertura.criar {hostId, typeId, offset}. NUNCA use o eixo das paredes como contorno de piso, laje ou telhado. ' +
  'Com telhado manual, anexe paredes com parede.editar {id, patch:{attachTopToRoof:true}}. ' +
  'Responda em português, curto, dizendo o que foi aplicado e as suposições (e que medidas de cômodo são entre eixos).';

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
        'Lista o catálogo de ações do host (id, grupo, mutates) ou descreve uma ação com "id", incluindo os ' +
        'parâmetros aceitos. Use antes de "hestia_action" para não adivinhar campos.',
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
        'Executa uma ação headless do registro do host. apply=false (padrão) só ensaia: devolve o diff e NÃO grava. ' +
        'apply=true grava o lote atômico (um único desfazer). Use "hestia_schema" para descobrir id e parâmetros. ' +
        'Para criar casa/sobrado/ambientes novos, chame primeiro "fluxo.propor" (somente leitura) e aguarde a aprovação do usuário.',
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
        'Captura determinística da vista e devolve metadados (kind, mime, largura, altura). A imagem pode ser mostrada ' +
        'no histórico do chat; a conferência visual automática usa capturas enxutas. Em "plan" informe levelId; em ' +
        '"section", sectionId; em "sheet", sheetId.',
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['plan', '3d', 'section', 'sheet'] },
          levelId: { type: 'string', description: 'nível (plan)' },
          sectionId: { type: 'string', description: 'seção (section)' },
          sheetId: { type: 'string', description: 'prancha (sheet)' },
          width: { type: 'integer', minimum: 64, maximum: 4096 },
          height: { type: 'integer', minimum: 64, maximum: 4096 },
          camera: {
            type: 'object',
            description: 'câmera explícita da captura 3D (eye/target/up/fov)',
            properties: {
              eye: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, required: ['x', 'y', 'z'] },
              target: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, required: ['x', 'y', 'z'] },
              up: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' }, z: { type: 'number' } }, required: ['x', 'y', 'z'] },
              fov: { type: 'number', minimum: 10, maximum: 120 },
            },
            required: ['eye', 'target'],
          },
          bbox: {
            type: 'object',
            description: 'região enquadrada na captura de planta (min/max em metros)',
            properties: {
              min: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
              max: { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] },
            },
            required: ['min', 'max'],
          },
        },
        required: ['kind'],
        additionalProperties: false,
      },
    },
  },
];
