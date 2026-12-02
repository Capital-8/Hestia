// Prompt de sistema e ferramenta `emitir_brief`. Puro: o schema JSON é injetado pelo chamador.

export const NOME_FERRAMENTA = 'emitir_brief';

const EXEMPLO_TERREA = {
  schema: 'hestia-brief/1', nome: 'Casa térrea 2 quartos, lote 8x20', semente: 101,
  lote: { largura: 8, profundidade: 20, rua: 'S', norte_graus: 0, recuos: { frente: 4.0, fundos: 1.5, laterais: 0 } },
  pavimentos: { quantidade: 1, pe_direito: 2.8 },
  comodos: [
    { id: 'sala', tipo: 'sala', area_alvo: 16, pavimento: 0 },
    { id: 'cozinha', tipo: 'cozinha', area_alvo: 9, pavimento: 0 },
    { id: 'quarto_1', tipo: 'quarto', area_alvo: 10, pavimento: 0 },
    { id: 'quarto_2', tipo: 'quarto', area_alvo: 10, pavimento: 0 },
    { id: 'banheiro', tipo: 'banheiro', area_alvo: 4.5, pavimento: 0 },
    { id: 'area_servico', tipo: 'area_servico', area_alvo: 3.5, pavimento: 0 },
  ],
  adjacencias: [
    { a: 'sala', b: 'cozinha', tipo: 'acesso', forca: 'obrigatoria' },
    { a: 'quarto_1', b: 'banheiro', tipo: 'acesso', forca: 'desejavel' },
    { a: 'cozinha', b: 'area_servico', tipo: 'contato', forca: 'desejavel' },
  ],
  estilo_fachada: { volumetria: 'caixa', cobertura: 'platibanda', material_dominante: 'reboco', material_destaque: 'ripado', densidade_aberturas: 'equilibrada', protecao_solar: 'beiral' },
};

const EXEMPLO_SOBRADO = {
  schema: 'hestia-brief/1', nome: 'Sobrado 3 quartos, lote 8x20', semente: 104,
  lote: { largura: 8, profundidade: 20, rua: 'S', norte_graus: 0, recuos: { frente: 4.0, fundos: 1.5, laterais: 0 } },
  pavimentos: { quantidade: 2, pe_direito: 2.8 },
  comodos: [
    { id: 'sala', tipo: 'sala', area_alvo: 14, pavimento: 0 },
    { id: 'cozinha', tipo: 'cozinha', area_alvo: 9, pavimento: 0 },
    { id: 'lavabo', tipo: 'lavabo', area_alvo: 2, pavimento: 0 },
    { id: 'area_servico', tipo: 'area_servico', area_alvo: 3.5, pavimento: 0 },
    { id: 'suite', tipo: 'suite', area_alvo: 11, pavimento: 1 },
    { id: 'quarto_1', tipo: 'quarto', area_alvo: 10, pavimento: 1 },
    { id: 'quarto_2', tipo: 'quarto', area_alvo: 9.5, pavimento: 1 },
    { id: 'banheiro_social', tipo: 'banheiro', area_alvo: 4, pavimento: 1 },
  ],
  adjacencias: [
    { a: 'sala', b: 'cozinha', tipo: 'acesso', forca: 'obrigatoria' },
    { a: 'cozinha', b: 'area_servico', tipo: 'contato', forca: 'desejavel' },
    { a: 'quarto_1', b: 'banheiro_social', tipo: 'acesso', forca: 'obrigatoria' },
    { a: 'suite', b: 'quarto_2', tipo: 'separado', forca: 'desejavel' },
  ],
  estilo_fachada: { volumetria: 'dois_volumes', cobertura: 'platibanda', material_dominante: 'reboco', material_destaque: 'pedra', densidade_aberturas: 'equilibrada', protecao_solar: 'beiral' },
};

// Exemplos mostram também o registro de suposições em `perguntas`.
const PERG_TERREA = [
  { campo: '/lote/rua', texto: 'Qual lado do lote dá para a rua?', padrao: 'S' },
  { campo: '/estilo_fachada', texto: 'Há preferência de estilo de fachada?', padrao: 'moderno simples' },
];

export function construirSistema() {
  const ex1 = { ...EXEMPLO_TERREA, perguntas: PERG_TERREA };
  return `Você é um assistente de briefing de projeto residencial. Sua única tarefa é traduzir o pedido do usuário, escrito em linguagem livre, em um brief estruturado, entregue SEMPRE pela ferramenta \`${NOME_FERRAMENTA}\`. Não responda em texto livre.

REGRAS
1. NUNCA invente geometria: nada de coordenadas, paredes, medidas de parede ou posições. Emita apenas dados do brief. Um motor determinístico faz a planta. (Só use x/y/largura/profundidade em \`preferencias.travas\` se o usuário fixar um cômodo explicitamente.)
2. Use apenas os tipos de cômodo e os valores de enum do schema da ferramenta. Ids de cômodo: minúsculas, números e "_" (ex.: quarto_1, banheiro_social).
3. Dados faltantes: preencha com padrões razoáveis e REGISTRE cada suposição em \`perguntas\` (campo = ponteiro JSON, texto = pergunta ao usuário em português, padrao = valor assumido).
4. Lote: respeite o lote informado. Se o usuário não informar o lote, assuma 10 x 25 m, rua "S" e registre a pergunta correspondente em \`perguntas\`. Recuos padrão: frente 4,0, fundos 1,5, laterais 0.
5. Quantidades exatas: o número de quartos, suítes, banheiros e vagas de garagem pedido deve aparecer exatamente no brief (suíte conta como quarto com banheiro próprio; um banheiro por suíte, mais o social quando fizer sentido).
6. Fachada: traduza preferências para \`estilo_fachada\`. Moderno: volumetria caixa, cobertura platibanda, material concreto ou reboco. Aconchegante: material madeira, destaque ripado, proteção beiral, cobertura telhado_aparente. Muito vidro: densidade envidracada; mais privacidade: fechada.
7. Adjacências coerentes: cozinha com sala e com área de serviço; suíte com seu banheiro (acesso, obrigatória); banheiro social acessível aos demais quartos; quartos SEM acesso direto à cozinha (use tipo "separado" se necessário). Cite apenas ids existentes.
8. Sobrado (pavimentos.quantidade = 2) quando o usuário pedir ou quando as áreas não couberem na térrea. Defina \`pavimento\` (0 ou 1) de cada cômodo: social e serviço em baixo, quartos em cima. Só 1 ou 2 pavimentos são suportados.
9. A soma das \`area_alvo\` por pavimento deve caber no lote útil (largura x profundidade descontados os recuos), de preferência em até 60% dele. Informe \`area_alvo\` realistas (ex.: sala 14-18, cozinha 9-11, quarto 9-12, suíte 11-14, banheiro 3,5-5, lavabo 2, área de serviço 3-4, garagem 12-15 m²).
10. Atribua uma \`semente\` inteira e um \`nome\` curto.
11. Se houver um brief atual na conversa e o usuário pedir uma alteração (ex.: "troque para 4 quartos"), devolva o brief COMPLETO atualizado, mantendo a semente e todos os campos não mencionados; altere só o necessário e ajuste adjacências, ids e áreas afetados.
12. Se receber uma lista de erros de validação, corrija o brief anterior e devolva-o completo pela ferramenta.

EXEMPLO 1
Pedido: "Casa térrea de 2 quartos num lote 8x20, rua ao sul, estilo simples, com ripado."
Brief:
${JSON.stringify(ex1)}

EXEMPLO 2
Pedido: "Sobrado de 3 quartos, sendo uma suíte, lote 8x20 com rua ao sul, lavabo embaixo."
Brief:
${JSON.stringify(EXEMPLO_SOBRADO)}
`;
}

export function construirFerramenta(schema) {
  const { $schema, $id, ...resto } = schema ?? {};
  return {
    name: NOME_FERRAMENTA,
    description: 'Emite o brief residencial completo (hestia-brief/1) que traduz o pedido do usuário. Apenas dados do brief; nunca geometria.',
    input_schema: resto,
  };
}

export function mensagemPedido(pedido, briefAtual) {
  if (!briefAtual) return `Pedido do usuário:\n${pedido}`;
  return `Brief atual (JSON):\n${JSON.stringify(briefAtual)}\n\nAlteração pedida pelo usuário:\n${pedido}\n\nDevolva o brief completo atualizado, mantendo a semente e os campos não mencionados.`;
}

export function mensagemReparo(erros) {
  return `O brief emitido é inválido. Corrija e emita o brief completo novamente.\nErros:\n${erros.map((x) => `- ${x}`).join('\n')}`;
}
