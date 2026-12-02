// Família fachada: alinhamento de janelas entre pavimentos, vidro a oeste, peitoris.
import { TOL, f2, TIPOS_BANHEIRO, limitesRegra } from './util.js';
import { comodoDaAbertura, orientacaoReal } from './contexto.js';

const coordAoLongo = (a) => (a.parede.horizontal ? a.centro[0] : a.centro[1]);

export function checarFachada(ctx, saida) {
  const { regras } = ctx;
  const janelas = ctx.aberturas.filter((a) => a.tipo === 'janela' && a.parede.papel === 'externa');
  const tol = regras.valor('fachada.janela_alinhamento_tol');
  const eixos = new Map((ctx.layout.fachadas?.eixos ?? []).map((e) => [e.id, e]));

  // Janelas agrupadas pelo eixo vertical a que declaram pertencer.
  const grupos = new Map();
  for (const j of janelas) {
    if (!j.eixo_vertical) continue;
    if (!grupos.has(j.eixo_vertical)) grupos.set(j.eixo_vertical, []);
    grupos.get(j.eixo_vertical).push(j);
  }
  for (const [eid, lista] of grupos) {
    const eixo = eixos.get(eid);
    const coords = lista.map(coordAoLongo);
    const dispersao = Math.max(...coords) - Math.min(...coords);
    const pavs = new Set(lista.map((j) => j.pavimento));
    if (pavs.size > 1 && dispersao > tol + TOL) {
      saida.registrar('fachada.janela_alinhamento_tol', `As janelas ${lista.map((j) => j.id).join(', ')} do eixo ${eid} estão desalinhadas entre pavimentos em ${f2(dispersao)} m (tolerância ${f2(tol)} m).`,
        { elementos: lista.map((j) => j.id), desvio: (dispersao - tol) / tol });
      continue;
    }
    if (!eixo) {
      saida.registrar('fachada.janela_alinhamento_tol', `As janelas ${lista.map((j) => j.id).join(', ')} citam o eixo ${eid}, que não existe em fachadas.eixos.`, { elementos: lista.map((j) => j.id) });
      continue;
    }
    for (const j of lista) {
      const desvio = Math.abs(coordAoLongo(j) - eixo.posicao);
      if (desvio > tol + TOL) {
        saida.registrar('fachada.janela_alinhamento_tol', `A janela ${j.id} está ${f2(desvio)} m fora do eixo ${eid} (tolerância ${f2(tol)} m).`, { elementos: [j.id], desvio: (desvio - tol) / tol });
      }
    }
  }

  // Razão de vidro na face oeste real (área de vidro / área de fachada oeste).
  const vidroMax = regras.valor('fachada.vidro_max_oeste');
  let areaFachada = 0;
  let areaVidro = 0;
  const ids = [];
  for (const w of ctx.paredes) {
    if (w.papel !== 'externa' || orientacaoReal(ctx, w) !== 'O') continue;
    areaFachada += w.comprimento * (ctx.pavimentos.get(w.pavimento)?.pe_direito ?? 0);
  }
  for (const a of ctx.aberturas) {
    if (!a.ehVidro || a.parede.papel !== 'externa' || orientacaoReal(ctx, a.parede) !== 'O') continue;
    areaVidro += a.largura * a.altura;
    ids.push(a.id);
  }
  if (areaFachada > TOL) {
    const razao = areaVidro / areaFachada;
    if (razao > vidroMax + TOL) {
      saida.registrar('fachada.vidro_max_oeste', `A face oeste tem ${f2(razao)} de vidro (${ids.join(', ')}), acima do máximo de ${f2(vidroMax)}.`, { elementos: ids, desvio: (razao - vidroMax) / (1 - vidroMax) });
    }
  }

  // Peitoris dentro da faixa padrão (banheiros ficam livres para janela alta).
  const { valor: padrao, min, max } = limitesRegra(regras, 'janela.peitoril_padrao');
  const lo = min ?? padrao;
  const hi = max ?? padrao;
  for (const j of janelas) {
    const c = comodoDaAbertura(ctx, j);
    if (c && TIPOS_BANHEIRO.includes(c.tipo)) continue;
    if (j.peitoril < lo - TOL || j.peitoril > hi + TOL) {
      const fora = j.peitoril < lo ? lo - j.peitoril : j.peitoril - hi;
      saida.registrar('janela.peitoril_padrao', `A janela ${j.id}${c ? ` (${c.id})` : ''} tem peitoril de ${f2(j.peitoril)} m, fora da faixa ${f2(lo)} a ${f2(hi)} m que alinha os peitoris da fachada.`, { elementos: [j.id], desvio: fora / padrao });
    }
  }
}
