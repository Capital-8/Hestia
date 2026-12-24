/** O espaçamento pedido é o real: medido ao longo do lance inclinado (e na largura, para as barras longitudinais). */
import { describe, expect, it } from 'vitest';
import { barrasDoElemento, lancesDaEscada, stairBaseZ, stairTopZ, type ArmaduraBarra, type NegativaNoApoio, type Stair } from '@hestia/model';
import { CASOS } from './escada/basicos.ts';
import { apoios, escadaPelaFerramenta, type Obra } from './escada/projetos.ts';

const NEG: NegativaNoApoio = { bitolaMm: 8, espacamentoCm: 15, avancoLanceM: 1, entraLajeM: 0.5, distribuicao: { bitolaMm: 6.3, espacamentoCm: 20 } };
const viga = { laje: true, viga: true };
const reta = (): Obra => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), viga, viga);

function lancesDe(o: Obra) {
  const p = o.store.project;
  const s = p.elements[o.stairId] as Stair;
  return lancesDaEscada(s, p.stairTypes[s.typeId]!, stairBaseZ(p, s), stairTopZ(p, s));
}

/** Meio do trecho mais comprido em planta, e a sua direção. */
function principal(b: ArmaduraBarra) {
  let melhor = { meio: b.pontos[0]!, dir: [1, 0] as [number, number], len: -1 };
  b.pontos.slice(1).forEach((q, i) => {
    const a = b.pontos[i]!;
    const len = Math.hypot(q[0] - a[0], q[1] - a[1]);
    if (len > melhor.len) melhor = { meio: [(a[0] + q[0]) / 2, (a[1] + q[1]) / 2, (a[2] + q[2]) / 2], dir: [(q[0] - a[0]) / len, (q[1] - a[1]) / len], len };
  });
  return melhor;
}

function conferir(o: Obra): number {
  const barras = barrasDoElemento(o.store.project, o.stairId);
  let pares = 0;
  for (const l of lancesDe(o)) {
    const grupos = new Map<string, { eixo: number; z: number }[]>();
    const passos = new Map<string, number>();
    for (const b of barras) {
      if (b.lanceIndice !== l.indice || b.espacamentoM === undefined) continue;
      const { meio, dir } = principal(b);
      const s = (meio[0] - l.origem.x) * l.eixo.x + (meio[1] - l.origem.y) * l.eixo.y;
      const n = -(meio[0] - l.origem.x) * l.eixo.y + (meio[1] - l.origem.y) * l.eixo.x;
      const atravessada = Math.abs(dir[0] * l.eixo.x + dir[1] * l.eixo.y) < 0.1;
      // Fora do trecho do lance são as do patamar; a armadura superior vai até dentro do apoio.
      if (!b.negativaApoio && (s < -0.001 || s > l.L + 0.001)) continue;
      const chave = `${atravessada ? 'atravessada' : 'longa'}|${b.papel}|${b.face}|${b.bitolaMm}|${b.negativaApoio ?? ''}`;
      passos.set(chave, b.espacamentoM);
      grupos.set(chave, [...(grupos.get(chave) ?? []), atravessada ? { eixo: s, z: meio[2] } : { eixo: n, z: 0 }]);
    }
    for (const [chave, pos] of grupos) {
      pos.sort((a, b) => a.eixo - b.eixo);
      for (let i = 1; i < pos.length; i++) {
        const d = Math.hypot(pos[i]!.eixo - pos[i - 1]!.eixo, pos[i]!.z - pos[i - 1]!.z);
        expect(d, `lance ${l.indice} ${chave} barra ${i}`).toBeLessThanOrEqual(passos.get(chave)! + 0.001);
        pares++;
      }
    }
  }
  return pares;
}

describe('espaçamento real das barras', () => {
  it.each(CASOS)('%s: vizinhas nunca passam do espaçamento pedido', (_nome, montar) => {
    expect(conferir(montar())).toBeGreaterThan(5);
  });

  it('com a armadura superior no apoio também', () => {
    const o = reta();
    o.store.exec({ type: 'updateElements', ids: [o.stairId], patch: { armaduraApoioSuperior: { saida: NEG, chegada: NEG } } });
    expect(conferir(o)).toBeGreaterThan(5);
  });

  it('o número de transversais sai do comprimento inclinado', () => {
    const o = reta();
    const l = lancesDe(o)[0]!;
    const transversais = barrasDoElemento(o.store.project, o.stairId).filter((b) => {
      const { dir } = principal(b);
      return b.face === 'inferior' && b.espacamentoM !== undefined && Math.abs(dir[0] * l.eixo.x + dir[1] * l.eixo.y) < 0.1;
    });
    const passo = transversais[0]!.espacamentoM!;
    // Uma a meio espaço de cada ponta: n = teto(inclinado / passo). Pela horizontal seriam menos.
    const n = Math.ceil(l.L / l.cos / passo);
    expect(n).toBeGreaterThan(Math.floor(l.L / passo) + 1);
    expect(transversais).toHaveLength(n);
  });
});
