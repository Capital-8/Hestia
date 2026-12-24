/**
 * Fechamento interno/varanda e mobília mínima dos quartos nas casas de estudo que já eram geradas.
 * Nenhum limite entre ambiente interno e varanda, sacada ou exterior fica aberto; todo quarto recebe cama; na C5,
 * a Suíte 3 recebe cama e armário e a mesa de jantar tem quatro lugares; na S5, a Varanda da Frente é fechada para a
 * circulação e dividida da varanda vizinha, de outra suíte.
 */
import { createEmptyProject } from '@hestia/model';
import { beforeAll, describe, expect, it } from 'vitest';
import { PROGRAMAS_DE_ESTUDO } from '../../../../../../tools/arquiteto/programas-estudo.ts';
import { comprimentoEscadaU, escolherSolucao } from './programa.ts';
import { Espaco } from './mobilia/espaco.ts';
import { arranjarQuarto } from './mobilia/intimo.ts';
import { mobiliarPlanta } from './mobilia/index.ts';
import type { Solucao } from './gerar.ts';
import type { Programa } from './tipos.ts';

const CASAS = ['C1', 'C2', 'C5', 'S2', 'S3', 'S4', 'S5', 'pedido2'] as const;

const solucoes = new Map<string, Solucao>();

beforeAll(() => {
  for (const id of CASAS) {
    const caso = PROGRAMAS_DE_ESTUDO.find((c) => c.id === id)!;
    const vazio = createEmptyProject('prova-casas', 'pt');
    const pavimentos = caso.acao === 'sobrado.criar' ? 2 : 1;
    const escolha = escolherSolucao(vazio, { ...caso.params, telhado: true }, { levelId: 'lv_0', pavimentos, comprimentoEscada: pavimentos === 2 ? comprimentoEscadaU(vazio, 3) : 3.19 });
    solucoes.set(id, escolha.solucao);
  }
}, 120_000);

describe('casas geradas: fechamento e mobília dos quartos', () => {
  const ABERTOS = new Set(['varanda', 'garagem']);

  it('nenhum limite aberto entre ambiente interno e varanda, sacada ou exterior', () => {
    for (const id of CASAS) {
      const s = solucoes.get(id)!;
      s.planta.pavimentos.forEach((pav, i) => {
        const uso = new Map(pav.comodos.map((c) => [c.chave, c.uso] as const));
        const aberto = (chave: string): boolean => chave === 'exterior' || ABERTOS.has(uso.get(chave) ?? '');
        for (const t of s.geometrias[i]!.trechos) {
          if (t.tipo !== 'aberta') continue;
          const [a, b] = t.entre;
          const aInterno = a !== 'exterior' && !aberto(a);
          const bInterno = b !== 'exterior' && !aberto(b);
          expect(aInterno && !bInterno || bInterno && !aInterno, `${id} pav${i}: limite aberto ${a}~${b}`).toBe(false);
        }
      });
    }
  });

  it('todo quarto tem cama', () => {
    for (const id of CASAS) {
      const s = solucoes.get(id)!;
      s.planta.pavimentos.forEach((pav, i) => {
        const moveis = s.moveis?.[i] ?? [];
        for (const c of pav.comodos.filter((q) => q.uso === 'quarto')) {
          const temCama = moveis.some((m) => m.ambiente === c.chave && m.familia === 'fam_cama');
          expect(temCama, `${id} pav${i}: ${c.nome} sem cama`).toBe(true);
        }
      });
    }
  });

  it('S5: vão da escada fechado para a Varanda da Frente e varandas de suítes diferentes divididas', () => {
    const s = solucoes.get('S5')!;
    const pav = s.planta.pavimentos[1]!;
    const g = s.geometrias[1]!;
    const daFrente = pav.comodos.find((c) => c.nome === 'Varanda da Frente')!;
    const vizinha = pav.comodos.find((c) => c.nome === 'Varanda')!;
    expect(daFrente).toBeDefined();
    expect(vizinha).toBeDefined();
    expect(daFrente.chave).not.toBe(vizinha.chave);
    const entre = (a: string, b: string) => g.trechos.filter((t) => (t.entre[0] === a && t.entre[1] === b) || (t.entre[0] === b && t.entre[1] === a));
    const escadaVaranda = entre('circulacao', daFrente.chave).filter((t) => Math.abs(t.a.y - 1.6) < 1e-6 && Math.abs(t.b.y - 1.6) < 1e-6);
    expect(escadaVaranda.length).toBeGreaterThan(0);
    for (const t of escadaVaranda) expect(t.tipo).toBe('externa');
    const divisa = entre(daFrente.chave, vizinha.chave);
    expect(divisa.length).toBeGreaterThan(0);
    for (const t of divisa) expect(t.tipo).not.toBe('aberta');
  });

  it('C5: Suíte 3 com cama e armário e mesa de jantar de quatro lugares', () => {
    const s = solucoes.get('C5')!;
    const pav = s.planta.pavimentos[0]!;
    const suite3 = pav.comodos.find((c) => c.nome === 'Suíte 3')!;
    expect(suite3).toBeDefined();
    const moveis = s.moveis?.[0] ?? [];
    const daSuite = moveis.filter((m) => m.ambiente === suite3.chave).map((m) => m.familia);
    expect(daSuite).toContain('fam_cama');
    expect(daSuite).toContain('fam_guarda_roupa_conjunto');
    const mesa = moveis.find((m) => m.familia === 'fam_mesa_cadeiras');
    expect(mesa).toBeDefined();
    expect(mesa!.valores?.['cadeiras']).toBe(4);
    expect(s.faltas?.some((f) => f.startsWith('Suíte 3:'))).toBe(false);
  });

  it('quarto impossível registra o motivo no aviso do gerador', () => {
    const c = { chave: 'q', nome: 'Quarto Mínimo', uso: 'quarto' as const, rets: [{ x0: 0, y0: 0, x1: 1, y1: 1 }] };
    const e = new Espaco(c, { trechos: [], portas: [] }, new Set(), new Set(), undefined, 0);
    const pronto = arranjarQuarto(e, { mestre: false, temCloset: false });
    expect(pronto.cama).toBe(0);
    expect(pronto.motivo).toBe('cama não coube sem bloquear porta, janela ou passagem');
    const m = mobiliarPlanta({ tipologia: 'teste', pavimentos: [{ comodos: [c], ligacoes: [] }] }, [{ trechos: [], portas: [] }], { suites: 0 } as Programa);
    const aviso = m.faltas.find((f) => f.startsWith('Quarto Mínimo:'));
    expect(aviso).toBeDefined();
    expect(aviso).toContain('cama não coube sem bloquear porta, janela ou passagem');
  });
});
