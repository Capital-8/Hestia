// Suplemento de exemplo "Cotas por lado" (runtime script; permissões model.read, actions.docs, actions.contribute e ui.*).
//
// O QUE ESTE EXEMPLO PROVA: um suplemento pode (a) PUBLICAR uma ação headless no catálogo do host com
// `contributes.actions[]` (aqui `com.exemplo:cotas.lado`, permissão `actions.contribute`) e (b) CHAMAR uma ação do
// host pelo `ctx.actions.run` (aqui `cotas.automaticas`, grupo `docs` → `actions.docs`). O lote nunca é aplicado pelo
// suplemento: ele devolve `{ commands }` (ação) ou `{ proposal: { label, commands } }` (comando da faixa) e o Hestia
// ensaia, mostra a prévia e só grava depois do clique em Aplicar, como UM passo de Desfazer.
//
// DOIS CAMINHOS, MESMO LOTE:
//   - a ação contribuída `cotas.lado` é chamada por outro agente/suplemento com parâmetros explícitos e devolve só os
//     comandos (o CHAMADOR segue o fluxo de prévia);
//   - o comando da faixa abre um diálogo simples (lado + afastamento) e o handler `aplicar` chama o MESMO `cotasPorLado` e
//     embrulha o resultado em `proposal`, para o usuário ver a prévia antes de aplicar.
//
// O host revalida tudo: nível existente, lados aceitos e o JSON Schema declarado em `contributes.actions[].params`.

const LADOS = ['todos', 'sul', 'norte', 'oeste', 'leste'];

/** Um lado declarado no manifesto, ou "todos". */
function ladoValido(valor) {
  return LADOS.includes(valor) ? valor : 'todos';
}

/** Número finito e positivo dentro da faixa do diálogo; caso contrário, `undefined` (o host usa o padrão). */
function medidaOpcional(valor) {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0 ? valor : undefined;
}

/** Nível pedido, ou o primeiro do projeto (só leitura). */
async function nivelDe(ctx, params) {
  const pedido = typeof params?.levelId === 'string' ? params.levelId.trim() : '';
  if (pedido !== '') return pedido;
  const projeto = await ctx.model.read();
  const id = projeto.levels?.[0]?.id;
  if (!id) throw new Error('o projeto precisa de pelo menos um nível para receber cotas');
  return id;
}

/**
 * Handler da ação contribuída `cotas.lado`: chama a ação do host e devolve os comandos, sem aplicar nada.
 * Parâmetros: `levelId` (opcional; ausente = primeiro nível), `lados`, `offset` e `espacamento`.
 */
export async function cotasPorLado(ctx, params) {
  if (!ctx.actions?.run) throw new Error('este Hestia não oferece ctx.actions.run; atualize o Hestia');
  const levelId = await nivelDe(ctx, params);
  const lados = ladoValido(params?.lados);
  const pedido = { levelId, lados };
  const offset = medidaOpcional(params?.offset);
  if (offset !== undefined) pedido.offset = offset;
  const espacamento = medidaOpcional(params?.espacamento);
  if (espacamento !== undefined) pedido.espacamento = espacamento;

  const resultado = await ctx.actions.run('cotas.automaticas', pedido);
  const commands = Array.isArray(resultado?.commands) ? resultado.commands : [];
  ctx.log?.info?.(`cotas.lado: ${commands.length} cota(s) no nível ${levelId} (lados: ${lados})`);
  return { commands };
}

/**
 * Handler do diálogo/faixa: o MESMO lote da ação, agora em `proposal` para a prévia obrigatória.
 * Valores do diálogo: `lado` (choice) e `offset` (length, em metros).
 */
export async function aplicar(ctx, valores) {
  const lados = ladoValido(valores?.lado);
  const params = { lados };
  const offset = medidaOpcional(valores?.offset);
  if (offset !== undefined) params.offset = offset;

  const { commands } = await cotasPorLado(ctx, params);
  if (commands.length === 0) {
    return {
      title: { pt: 'Cotas por lado', en: 'Dimensions by side' },
      message: {
        pt: 'Nenhuma cota encontrada neste nível. Confira se há paredes ou aberturas na planta.',
        en: 'No dimensions found on this level. Check whether the plan has walls or openings.',
      },
    };
  }
  return {
    proposal: {
      label: `Cotas automáticas (${lados})`,
      commands,
      note: `${commands.length} cota(s) vindas de cotas.automaticas; a prévia do Hestia confere antes de aplicar.`,
    },
  };
}
