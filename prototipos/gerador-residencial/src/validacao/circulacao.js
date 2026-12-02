// Família circulação: acessibilidade a partir da entrada, adjacências do brief, banheiro x cozinha.
import { f2, TIPOS_BANHEIRO } from './util.js';
import { retContato } from './geom.js';
import { construirGrafo, alcancaveis, caminhoMaisCurto, portaEntre } from './grafo.js';
import { comodosDaPorta } from './contexto.js';

export function checarCirculacao(ctx, saida) {
  const grafo = construirGrafo(ctx);

  for (const ab of grafo.invalidas) {
    saida.registrar('circulacao.porta_liga_invalida', `A porta ${ab.id} liga um cômodo que não existe no layout (${(ab.liga ?? []).join(', ')}).`, { elementos: [ab.id] });
  }

  // Todos os cômodos alcançáveis pela(s) porta(s) de entrada.
  if (ctx.comodos.length > 0) {
    if (grafo.entradas.length === 0) {
      saida.registrar('circulacao.alcancavel', 'O layout não tem porta de entrada ligando o exterior a um cômodo.', { elementos: [] });
    } else {
      const vistos = alcancaveis(grafo, grafo.entradas);
      for (const c of ctx.comodos) {
        if (!vistos.has(c.id)) {
          saida.registrar('circulacao.alcancavel', `O cômodo ${c.id} (${c.tipo}) não é alcançável por portas a partir da porta de entrada.`, { elementos: [c.id] });
        }
      }
    }
  }

  // Banheiro não abre direto para a cozinha.
  for (const ab of ctx.aberturas) {
    if (!ab.ehPorta) continue;
    const [x, y] = comodosDaPorta(ctx, ab).map((id) => ctx.comodoPorId.get(id));
    if (!x || !y) continue;
    const par = (x.tipo === 'cozinha' && TIPOS_BANHEIRO.includes(y.tipo)) || (y.tipo === 'cozinha' && TIPOS_BANHEIRO.includes(x.tipo));
    if (par) {
      saida.registrar('circulacao.banheiro_cozinha', `A porta ${ab.id} liga o banheiro ${TIPOS_BANHEIRO.includes(x.tipo) ? x.id : y.id} direto à cozinha ${x.tipo === 'cozinha' ? x.id : y.id}.`, { elementos: [ab.id, x.id, y.id] });
    }
  }

  // Adjacências pedidas no brief.
  for (const adj of ctx.brief.adjacencias ?? []) {
    const a = ctx.comodoPorId.get(adj.a);
    const b = ctx.comodoPorId.get(adj.b);
    if (!a || !b) continue; // ausência já é relatada em comodos.js
    const id = (adj.forca ?? 'desejavel') === 'obrigatoria' ? 'adjacencia.obrigatoria' : 'adjacencia.desejavel';
    const mesmoPav = a.pavimento === b.pavimento;
    const contato = mesmoPav && retContato(a.ret, b.ret, ctx.espMax);
    const porta = portaEntre(ctx, a.id, b.id);
    let falha = null;
    if (adj.tipo === 'acesso' && !porta) {
      const rota = caminhoMaisCurto(grafo, a.id, b.id);
      falha = `${adj.a} e ${adj.b} deviam ser ligados por porta direta, mas ${rota ? `o caminho mais curto passa por ${rota.caminho.join(' > ')} (${f2(rota.distancia)} m)` : 'não há caminho entre eles'}.`;
    } else if (adj.tipo === 'contato' && !contato) {
      falha = `${adj.a} e ${adj.b} deviam dividir uma parede, mas não se tocam.`;
    } else if (adj.tipo === 'separado' && (contato || porta)) {
      falha = `${adj.a} e ${adj.b} deviam ficar separados, mas ${porta ? `têm a porta ${porta.id}` : 'dividem uma parede'}.`;
    }
    if (falha) saida.registrar(id, `Adjacência ${adj.tipo} não cumprida: ${falha}`, { elementos: [adj.a, adj.b] });
  }
}
