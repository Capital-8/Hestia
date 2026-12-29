import type { AvisoRoteamentoFiacao, CanalBase, RotaFioFisico } from './quadroFiacaoRoteadorTipos.ts';
import { sugestaoDoCanal } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Capacidade dos canais da fiação do quadro: quando a soma dos condutores não cabe na largura livre, avisa a medida que
 * falta e uma sugestão (os fios são desenhados mais finos para continuar separados).
 */

export function aplicarAvisosCapacidadeFiacao(
  canais: readonly CanalBase[],
  rotas: ReadonlyMap<string, RotaFioFisico>,
  folga: number,
  avisos: AvisoRoteamentoFiacao[],
): void {
  for (const c of canais) {
    if (c.fios.length === 0) continue;
    let somaDiam = 0;
    for (const fioId of c.fios) {
      const rota = rotas.get(fioId);
      if (rota) somaDiam += rota.diametroMm;
    }
    const precisa = somaDiam + folga * (c.fios.length + 1);
    const largura = c.max - c.min;
    if (precisa > largura + 1e-6) {
      c.precisa = precisa;
      c.excede = true;
      const sugestao = sugestaoDoCanal(c.rotulo);
      avisos.push({
        codigo: 'canal-cheio', severidade: 'aviso', canalId: c.id, canalRotulo: c.rotulo,
        precisaMm: Math.ceil(precisa * 10) / 10, hojeMm: Math.round(largura * 10) / 10, sugestao,
        mensagem: `${c.rotulo} precisa de ${Math.ceil(precisa * 10) / 10} mm; hoje ${Math.round(largura * 10) / 10} mm. Sugestão: ${sugestao}.`,
      });
    } else {
      c.precisa = precisa;
    }
  }
}

/** Marca os fios que passam por canal com capacidade excedida (reuso de pista ou soma de diâmetros acima da largura). */
export function marcarRotasEmCanalExcedido(
  canais: readonly CanalBase[],
  rotas: ReadonlyMap<string, RotaFioFisico>,
): void {
  for (const c of canais) {
    if (!c.excede) continue;
    for (const fioId of c.fios) {
      const rota = rotas.get(fioId);
      if (rota) rota.excedeCanal = true;
    }
  }
}
