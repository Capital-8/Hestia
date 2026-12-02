// Família conforto: áreas úmidas agrupadas e ventilação cruzada.
import { TOL, TIPOS_UMIDOS, TIPOS_PERMANENCIA, temRegra } from './util.js';
import { retContato, areaSobreposta } from './geom.js';
import { vidrosPorComodo, orientacaoReal } from './contexto.js';

const ligado = (a, b, folga) =>
  a.pavimento === b.pavimento ? retContato(a.ret, b.ret, folga) : Math.abs(a.pavimento - b.pavimento) === 1 && areaSobreposta(a.ret, b.ret) > TOL * TOL;

export function checarConforto(ctx, saida) {
  const { regras, brief } = ctx;

  // Áreas úmidas: componentes conexos por parede comum (mesmo pavimento) ou sobreposição em planta (pavimentos vizinhos).
  const agrupar = temRegra(regras, 'conforto.areas_umidas_agrupadas') ? regras.valor('conforto.areas_umidas_agrupadas') : true;
  if (agrupar && brief.preferencias?.areas_umidas_agrupadas !== false) {
    const umidos = ctx.comodos.filter((c) => TIPOS_UMIDOS.includes(c.tipo));
    if (umidos.length > 1) {
      const comp = umidos.map((_, i) => i);
      const raiz = (i) => (comp[i] === i ? i : (comp[i] = raiz(comp[i])));
      for (let i = 0; i < umidos.length; i += 1) {
        for (let j = i + 1; j < umidos.length; j += 1) {
          if (ligado(umidos[i], umidos[j], ctx.espMax)) comp[raiz(i)] = raiz(j);
        }
      }
      const grupos = new Map();
      umidos.forEach((c, i) => {
        const r = raiz(i);
        if (!grupos.has(r)) grupos.set(r, []);
        grupos.get(r).push(c.id);
      });
      if (grupos.size > 1) {
        const lista = [...grupos.values()].map((g) => `{${g.join(', ')}}`).join(' e ');
        saida.registrar('conforto.areas_umidas_agrupadas', `As áreas úmidas estão separadas em ${grupos.size} grupos: ${lista}.`,
          { elementos: umidos.map((c) => c.id), desvio: (grupos.size - 1) / (umidos.length - 1) });
      }
    }
  }

  // Ventilação cruzada: cômodo de permanência com duas ou mais faces externas precisa de aberturas em faces diferentes.
  const cruzada = temRegra(regras, 'conforto.ventilacao_cruzada') ? regras.valor('conforto.ventilacao_cruzada') : true;
  if (cruzada && brief.preferencias?.ventilacao_cruzada !== false) {
    const vidros = vidrosPorComodo(ctx);
    const elegiveis = [];
    const falhas = [];
    for (const c of ctx.comodos) {
      if (!(ctx.briefComodo.get(c.id)?.exige_janela ?? TIPOS_PERMANENCIA.includes(c.tipo))) continue;
      const faces = new Set();
      for (const w of ctx.paredes) {
        if (w.papel !== 'externa' || w.pavimento !== c.pavimento) continue;
        const r = c.ret;
        const colado = w.horizontal
          ? Math.min(r.x1, w.fim) - Math.max(r.x0, w.ini) > TOL && Math.min(Math.abs(r.y0 - w.linha), Math.abs(r.y1 - w.linha)) <= w.espessura + TOL
          : Math.min(r.y1, w.fim) - Math.max(r.y0, w.ini) > TOL && Math.min(Math.abs(r.x0 - w.linha), Math.abs(r.x1 - w.linha)) <= w.espessura + TOL;
        if (colado) faces.add(orientacaoReal(ctx, w));
      }
      if (faces.size < 2) continue; // não há como ventilar em duas faces
      elegiveis.push(c);
      const comAbertura = new Set((vidros.get(c.id) ?? []).map((a) => orientacaoReal(ctx, a.parede)));
      if (comAbertura.size < 2) falhas.push(c);
    }
    if (falhas.length > 0) {
      saida.registrar('conforto.ventilacao_cruzada', `Sem ventilação cruzada (aberturas em uma única face, apesar de haver duas faces externas): ${falhas.map((c) => c.id).join(', ')}.`,
        { elementos: falhas.map((c) => c.id), desvio: falhas.length / elegiveis.length });
    }
  }
}
