import type {
  AvisoRoteamentoFiacao,
  CanalBase,
  CruzamentoFiacao,
  RotaFioFisico,
} from './quadroFiacaoRoteadorTipos.ts';
import { r3 } from './quadroFiacaoRoteadorTipos.ts';
import { cruzamSegmentos, sugestaoDoCanal } from './quadroFiacaoRoteadorGeometria.ts';

/*
 * Pós-processamento do roteamento da fiação do quadro (ficha elet-quadro-fiacao): avisos de capacidade dos canais
 * com a medida que falta e sugestão, e detecção de cruzamentos inevitáveis com deslocamento de camada.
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

export function detectarCruzamentosFiacao(
  lista: RotaFioFisico[],
  yBaseGlobal: number,
  passoCamada: number,
): CruzamentoFiacao[] {
  const cruzamentos: CruzamentoFiacao[] = [];
  const rotasPlanas = lista.filter((r) => !r.semRota && r.trechos.length > 0);
  for (let i = 0; i < rotasPlanas.length; i++) {
    const a = rotasPlanas[i]!;
    for (let j = i + 1; j < rotasPlanas.length; j++) {
      const b = rotasPlanas[j]!;
      const vistos = new Set<string>();
      for (const sa of a.trechos) {
        for (const sb of b.trechos) {
          const hit = cruzamSegmentos(sa, sb);
          if (!hit) continue;
          const chave = `${Math.round(hit.x * 100)}:${Math.round(hit.z * 100)}`;
          if (vistos.has(chave)) continue;
          vistos.add(chave);
          cruzamentos.push({ fioA: a.fioId, fioB: b.fioId, x: r3(hit.x), z: r3(hit.z) });
          a.cruzamentos += 1;
          b.cruzamentos += 1;
          if (a.camada === b.camada) {
            b.camada = a.camada + 1;
            b.deslocamentoCamadaMm = r3(b.camada * b.diametroMm);
            const yCamada = Math.max(2, yBaseGlobal - b.camada * passoCamada);
            for (let k = 1; k + 1 < b.pontos.length; k++) {
              const p = b.pontos[k]!;
              b.pontos[k] = [p[0], r3(yCamada), p[2]];
            }
          }
        }
      }
    }
  }
  return cruzamentos;
}
