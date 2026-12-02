// Oráculo: usa o próprio validador de aberturas (src/validacao/aberturas.js) sobre o pavimento
// para saber se uma abertura candidata gera violação. Garante geometria idêntica à do validador.
import { criarContexto } from '../validacao/contexto.js';
import { checarAberturas } from '../validacao/aberturas.js';
import { criarSaida } from '../validacao/util.js';

export function criarOraculo(layout, brief, regras) {
  const porPav = new Map();
  for (const p of layout.pavimentos) {
    porPav.set(p.indice, {
      comodos: layout.comodos.filter((c) => c.pavimento === p.indice),
      paredes: layout.paredes.filter((w) => w.pavimento === p.indice),
    });
  }
  function violacoes(pav, aberturas) {
    const base = porPav.get(pav);
    const sub = { pavimentos: layout.pavimentos, comodos: base.comodos, paredes: base.paredes, aberturas, escadas: [], fachadas: layout.fachadas };
    const ctx = criarContexto(sub, brief, regras);
    const saida = criarSaida(regras);
    checarAberturas(ctx, saida);
    return saida.violacoes;
  }
  return {
    /** Violações do pavimento que citam algum dos ids. */
    conflitos(pav, aberturas, ids) {
      const alvo = new Set(ids);
      return violacoes(pav, aberturas).filter((v) => (v.elementos ?? []).some((e) => alvo.has(e)));
    },
    /** Todas as violações de aberturas do pavimento. */
    todas: violacoes,
  };
}
