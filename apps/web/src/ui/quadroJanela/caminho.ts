import type { Esquema, TerminalEsquema } from './esquemaTipos.ts';

/*
 * Caminho elétrico de um módulo no desenho: os fios que chegam e saem dele e, a montante, tudo até a chegada do
 * medidor (atravessando barras e proteções pelo mesmo polo).
 */

const POLO_SAIDA = /^borne_saida_(.+?)(_p\d+)?$/;

/** Do lado de saída de uma proteção para o borne de entrada do mesmo polo. */
function entradaDoMesmoPolo(id: string): string | null {
  if (id.startsWith('borne_neutro_saida_')) return `borne_neutro_${id.slice('borne_neutro_saida_'.length)}`;
  const m = POLO_SAIDA.exec(id);
  return m ? `borne_entrada_${m[1]}${m[2] ?? ''}` : null;
}

export function caminhoDoModulo(e: Esquema, moduloId: string): Set<string> {
  const porTerminal = new Map<string, Array<{ fio: string; outro: string }>>();
  for (const f of e.fios) {
    for (const [a, b] of [[f.de, f.para], [f.para, f.de]] as const) {
      const lista = porTerminal.get(a) ?? [];
      lista.push({ fio: f.id, outro: b });
      porTerminal.set(a, lista);
    }
  }
  const fontes = (t: TerminalEsquema): boolean => t.categoria === 'entrada_geral' || t.categoria === 'modulo_saida' || t.id === 'terra_carcaca';
  const acesos = new Set<string>();
  const fila: string[] = [];
  const vistos = new Set<string>();
  for (const t of e.terminais.values()) {
    if (t.moduloId !== moduloId) continue;
    // Entradas do próprio módulo e pontas do circuito (fase, neutro e terra que vão ao eletroduto).
    const auxiliar = t.categoria === 'modulo_neutro' || t.categoria === 'modulo_terra';
    if (t.categoria === 'modulo_entrada' || auxiliar) fila.push(t.id);
    else for (const l of porTerminal.get(t.id) ?? []) acesos.add(l.fio);
  }
  while (fila.length > 0) {
    const id = fila.pop()!;
    if (vistos.has(id)) continue;
    vistos.add(id);
    for (const { fio, outro } of porTerminal.get(id) ?? []) {
      acesos.add(fio);
      const t = e.terminais.get(outro);
      if (!t) continue;
      const entrada = t.categoria === 'modulo_saida' ? entradaDoMesmoPolo(t.id) : null;
      if (entrada) fila.push(entrada);
      else if (t.categoria === 'modulo_entrada') fila.push(t.id);
      else if (t.barramentoId) {
        fila.push(`bus_${t.barramentoId}_entrada`);
        // Barra alimentada por um terminal comum em vez da entrada.
        for (const u of e.terminais.values()) {
          if (u.barramentoId !== t.barramentoId) continue;
          for (const l of porTerminal.get(u.id) ?? []) {
            const origem = e.terminais.get(l.outro);
            if (origem && fontes(origem)) { acesos.add(l.fio); const en = entradaDoMesmoPolo(origem.id); if (en) fila.push(en); else if (origem.id === 'terra_carcaca') fila.push(origem.id); }
          }
        }
      } else if (t.id === 'terra_carcaca') fila.push(t.id);
    }
  }
  return acesos;
}
