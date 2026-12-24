import type { Esquema } from './esquemaTipos.ts';

/*
 * Caminho elétrico de um módulo no desenho: os fios que saem dele e, a montante, só o trecho que o alimenta até a
 * chegada do medidor (atravessando barras e proteções pelo mesmo polo). Os vizinhos ligados ao mesmo pente ficam de
 * fora.
 */

const POLO_SAIDA = /^borne_saida_(.+?)(_p\d+)?$/;

/** Do lado de saída de uma proteção para o borne de entrada do mesmo polo. */
function entradaDoMesmoPolo(id: string): string | null {
  if (id.startsWith('borne_neutro_saida_')) return `borne_neutro_${id.slice('borne_neutro_saida_'.length)}`;
  const m = POLO_SAIDA.exec(id);
  return m ? `borne_entrada_${m[1]}${m[2] ?? ''}` : null;
}

interface Passo { de: string; fio?: string }

export function caminhoDoModulo(e: Esquema, moduloId: string): Set<string> {
  const vizinhos = new Map<string, Array<{ para: string; fio?: string }>>();
  const unir = (a: string, b: string, fio?: string): void => {
    const lista = vizinhos.get(a) ?? [];
    lista.push(fio === undefined ? { para: b } : { para: b, fio });
    vizinhos.set(a, lista);
  };
  const fiosDe = new Map<string, string[]>();
  for (const f of e.fios) {
    unir(f.de, f.para, f.id);
    unir(f.para, f.de, f.id);
    for (const ponta of [f.de, f.para]) fiosDe.set(ponta, [...(fiosDe.get(ponta) ?? []), f.id]);
  }
  const daBarra = new Map<string, string[]>();
  for (const t of e.terminais.values()) {
    // Dentro da peça a corrente vai da entrada para a saída; dentro da barra, para todos os parafusos.
    const entrada = t.categoria === 'modulo_saida' ? entradaDoMesmoPolo(t.id) : null;
    if (entrada) unir(entrada, t.id);
    if (t.barramentoId !== undefined) daBarra.set(t.barramentoId, [...(daBarra.get(t.barramentoId) ?? []), t.id]);
  }

  // Do medidor para a frente, o menor caminho até cada ponto.
  const veio = new Map<string, Passo>();
  const fila = [...e.terminais.values()].filter((t) => t.categoria === 'entrada_geral').map((t) => t.id);
  const vistos = new Set(fila);
  const barrasAbertas = new Set<string>();
  for (let i = 0; i < fila.length; i += 1) {
    const id = fila[i]!;
    const barra = e.terminais.get(id)?.barramentoId;
    const naBarra = barra !== undefined && !barrasAbertas.has(barra) ? daBarra.get(barra)!.map((para) => ({ para, fio: undefined })) : [];
    if (barra !== undefined) barrasAbertas.add(barra);
    for (const { para, fio } of [...(vizinhos.get(id) ?? []), ...naBarra]) {
      if (vistos.has(para)) continue;
      vistos.add(para);
      veio.set(para, fio === undefined ? { de: id } : { de: id, fio });
      fila.push(para);
    }
  }

  const acesos = new Set<string>();
  for (const t of e.terminais.values()) {
    if (t.moduloId !== moduloId) continue;
    // O que sai da peça acende direto; a entrada só pelo caminho de quem a alimenta (ou tudo, se ainda não há).
    if (t.categoria !== 'modulo_entrada' || !vistos.has(t.id)) for (const fio of fiosDe.get(t.id) ?? []) acesos.add(fio);
    for (let p = veio.get(t.id); p; p = veio.get(p.de)) if (p.fio !== undefined) acesos.add(p.fio);
  }
  return acesos;
}
