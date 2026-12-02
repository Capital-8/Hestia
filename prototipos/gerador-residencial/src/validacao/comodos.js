// Família cômodos: presença, área mínima por tipo, janela exigida e razão de iluminação.
import { TOL, f2, TIPOS_PERMANENCIA, temRegra } from './util.js';
import { vidrosPorComodo } from './contexto.js';

export function checarComodos(ctx, saida) {
  const { regras, comodos, briefComodo } = ctx;

  // Todo cômodo do brief existe no layout (e no pavimento pedido).
  for (const [id, bc] of briefComodo) {
    const c = ctx.comodoPorId.get(id);
    if (!c) {
      saida.registrar('comodo.presente', `O cômodo ${id} (${bc.tipo}) pedido no brief não existe no layout.`, { elementos: [id] });
    } else if (Number.isInteger(bc.pavimento) && bc.pavimento !== c.pavimento) {
      saida.registrar('comodo.presente', `O cômodo ${id} foi pedido no pavimento ${bc.pavimento}, mas está no pavimento ${c.pavimento}.`, { elementos: [id] });
    }
  }

  const exigeJanela = temRegra(regras, 'comodo.janela_exigida') ? regras.valor('comodo.janela_exigida') : true;
  const razaoMin = regras.valor('janela.area_min_razao');
  const vidros = vidrosPorComodo(ctx);

  for (const c of comodos) {
    const bc = briefComodo.get(c.id);

    // Área mínima: regra do tipo, elevada pela área mínima do próprio brief se houver.
    const idArea = `comodo.${c.tipo}.area_min`;
    const minRegra = temRegra(regras, idArea) ? regras.valor(idArea) : null;
    const minimo = Math.max(minRegra ?? 0, bc?.area_min ?? 0);
    if (minimo > 0 && c.area < minimo - TOL) {
      saida.registrar(minRegra !== null ? idArea : 'comodo.area_min_brief',
        `O cômodo ${c.id} (${c.tipo}) tem ${f2(c.area)} m², abaixo do mínimo de ${f2(minimo)} m².`,
        { elementos: [c.id], desvio: (minimo - c.area) / minimo });
    }

    // Janela e iluminação nos cômodos de permanência (ou onde o brief exige).
    const precisa = bc?.exige_janela ?? TIPOS_PERMANENCIA.includes(c.tipo);
    if (!precisa || !exigeJanela) continue;
    const lista = vidros.get(c.id) ?? [];
    if (lista.length === 0) {
      saida.registrar('comodo.janela_exigida', `O cômodo ${c.id} (${c.tipo}) não tem janela para o exterior.`, { elementos: [c.id] });
      continue;
    }
    const areaVidro = lista.reduce((s, a) => s + a.largura * a.altura, 0);
    const razao = areaVidro / c.area;
    if (razao < razaoMin - TOL) {
      saida.registrar('janela.area_min_razao', `O cômodo ${c.id} tem janelas de ${f2(areaVidro)} m² para ${f2(c.area)} m² de piso (razão ${f2(razao)}), abaixo do mínimo de ${f2(razaoMin)}.`,
        { elementos: [c.id, ...lista.map((a) => a.id)], desvio: (razaoMin - razao) / razaoMin });
    }
  }
}
