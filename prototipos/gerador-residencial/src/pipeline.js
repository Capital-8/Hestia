// Pipeline completo: brief -> candidatos -> fachada -> aberturas -> escadas -> validação -> ranking.
// Aberturas e escadas são importados de forma tardia para o pipeline rodar mesmo enquanto
// um módulo ainda não existe (devolve o layout sem aquela etapa e registra aviso).
import { gerarCandidatos } from './layout/gerar.js';
import { gerarFachada } from './fachada/fachada.js';
import { colocarAberturas } from './aberturas/aberturas.js';
import { colocarEscadas } from './escadas/escadas.js';
import { validar } from './validacao/validar.js';

/**
 * @param {object} brief
 * @param {object} regras resultado de carregarRegras
 * @param {{ n?: number }} [opcoes]
 * @returns {object[]} layouts completos, do melhor para o pior (menor pontuação primeiro)
 */
export function gerar(brief, regras, opcoes = {}) {
  const n = opcoes.n ?? 3;
  const base = gerarCandidatos(brief, regras, Math.max(n * 2, n));
  const completos = [];
  for (const cand of base) {
    let l = gerarFachada(cand, brief, regras);
    l = colocarAberturas(l, brief, regras);
    l = colocarEscadas(l, brief, regras);
    const r = validar(l, brief, regras);
    l.meta = {
      ...l.meta,
      pontuacao: r.pontuacao,
      violacoes: [...(cand.meta?.violacoes ?? []), ...r.violacoes],
      avisos: [...(cand.meta?.avisos ?? []), ...r.avisos],
    };
    completos.push(l);
  }
  completos.sort((a, b) => a.meta.pontuacao - b.meta.pontuacao);
  return completos.slice(0, n);
}
