// Ponto de entrada da validação e pontuação. Puro e determinístico.
//   validar(layout, brief, regras) -> { violacoes, avisos, pontuacao }
// pontuacao = soma das penalidades dos avisos + PENALIDADE_VIOLACAO por violação dura.
import { criarSaida, PENALIDADE_VIOLACAO } from './util.js';
import { criarContexto } from './contexto.js';
import { checarGeometria } from './geometria.js';
import { checarComodos } from './comodos.js';
import { checarAberturas } from './aberturas.js';
import { checarCirculacao } from './circulacao.js';
import { checarEscadas } from './escadas.js';
import { checarFachada } from './fachada.js';
import { checarConforto } from './conforto.js';

export { caminhoMaisCurto, construirGrafo } from './grafo.js';

export function validar(layout, brief, regras) {
  const ctx = criarContexto(layout, brief, regras);
  const saida = criarSaida(regras);
  checarGeometria(ctx, saida);
  checarComodos(ctx, saida);
  checarAberturas(ctx, saida);
  checarCirculacao(ctx, saida);
  checarEscadas(ctx, saida);
  checarFachada(ctx, saida);
  checarConforto(ctx, saida);
  const penalidades = saida.avisos.reduce((s, a) => s + a.penalidade, 0);
  return {
    violacoes: saida.violacoes,
    avisos: saida.avisos,
    pontuacao: penalidades + PENALIDADE_VIOLACAO * saida.violacoes.length,
  };
}
