import { describe, expect, it } from 'vitest';
import {
  capacidadeDoBorne,
  chegadaSugeridaDoQuadro,
  condutoresNoBorne,
  conferirQuadro,
  contextoDeCapacidade,
  createEmptyProject,
  familiaDaBiblioteca,
  ID_QUADRO_ELETRICO,
  pontosDeConexaoDoQuadro,
  secaoMaximaDoBorne,
  type CircuitoEletrico,
  type Component,
  type Familia,
} from '@hestia/model';
import { condutoresForaDaCaixa } from '../../../../../packages/model/src/quadroFiacaoDentroCasos.ts';
import { editor } from '../../editor/controller.ts';
import { aplicarValorDeParametro } from '../componentPropAcoes.ts';
import { arrumarTrilhos, colocarCircuito, colocarPeca, dimensionamentoDoQuadro, gravarChegada, ligarFaltantes } from './acoes.ts';
import { caminhoDoModulo } from './caminho.ts';
import { montarEsquema } from './esquema.ts';

const NOMES = ['Sala', 'Quarto', 'Suíte', 'Cozinha', 'Lavanderia', 'Garagem', 'Varanda', 'Escritório', 'Área externa', 'Corredor'];

/** Quadro de 54 posições cheio: geral, DPS, DR e 40 circuitos, alguns bifásicos de carga alta. */
function quadroLotado(): void {
  const p = createEmptyProject('pt');
  const familia = structuredClone(familiaDaBiblioteca(ID_QUADRO_ELETRICO) as Familia);
  p.componentFamilies = { [familia.id]: familia };
  p.elements.qd = {
    id: 'qd', kind: 'component', familyId: familia.id, typeId: null, levelId: 'lv_0', order: 1,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'QD1', values: { modulosDIN: 18 },
  };
  const circuitos: Record<string, CircuitoEletrico> = {};
  for (let i = 1; i <= 40; i += 1) {
    const bi = i % 9 === 0;
    circuitos[`c${i}`] = {
      id: `c${i}`, nome: `${i % 3 === 0 ? 'Iluminação' : 'Tomadas'} ${NOMES[i % NOMES.length]} ${i}`, quadroId: 'qd', cor: '#1c7ed6',
      tipo: i % 3 === 0 ? 'iluminacao' : bi ? 'tomadas_uso_especifico' : 'tomadas_uso_geral',
      tensao: bi ? 220 : 127, pontos: [{ componenteId: `p${i}`, potenciaVA: bi ? 3500 : 800 }],
    };
  }
  p.circuitosEletricos = circuitos;
  editor.load(p, 'lotado.hestia.json');
  const r = aplicarValorDeParametro(editor.store, ['qd'], 'modulosDIN', 54);
  if (!r.ok) throw new Error(r.erro);
}

const quadro = (): Component => editor.store.project.elements.qd as Component;

describe('quadro lotado de 54 posições', () => {
  it('liga tudo sem sobrar ponto, sem erro, sem borne cheio demais nem seção que não entra, e desenha legível', () => {
    quadroLotado();
    const s = editor.store;
    expect(gravarChegada(s, 'qd', chegadaSugeridaDoQuadro(s.project, quadro())).ok).toBe(true);
    for (const peca of ['geral', 'dps-1p', 'dr-2p']) expect(colocarPeca(s, 'qd', peca).ok, peca).toBe(true);
    for (let i = 1; i <= 40; i += 1) expect(colocarCircuito(s, 'qd', `c${i}`).ok, `c${i}`).toBe(true);
    // O pente só existe entre vizinhos da mesma fonte: primeiro se arrumam os trilhos.
    expect(arrumarTrilhos(s, 'qd').ok).toBe(true);
    const r = ligarFaltantes(s, 'qd');
    expect(r.ok && r.valor.semSolucao).toBe(0);
    const c = quadro();
    expect(conferirQuadro(s.project, c, dimensionamentoDoQuadro(s.project)).filter((x) => x.severidade === 'erro')).toEqual([]);

    const pontos = new Map(pontosDeConexaoDoQuadro(s.project, c).map((x) => [x.id, x]));
    const ctx = contextoDeCapacidade(s.project, c, [...pontos.values()]);
    expect([...pontos.values()].filter((pt) => condutoresNoBorne(ctx, pt, c.ligacoesQuadro!) > capacidadeDoBorne(ctx, pt)).map((pt) => pt.id)).toEqual([]);
    for (const l of c.ligacoesQuadro!) {
      for (const pt of [pontos.get(l.origem)!, pontos.get(l.destino)!]) {
        const m = c.modulos!.find((q) => q.id === pt.moduloId);
        expect(l.secaoMm2, `${l.origem}>${l.destino}`).toBeLessThanOrEqual(secaoMaximaDoBorne(pt, m));
      }
    }

    // Com as barras de distribuição da janela, nenhum condutor entra na parede da caixa.
    expect(condutoresForaDaCaixa(s.project, c)).toEqual([]);

    // Recolhido: pente desenhado como barra e saídas sem fio; todo fio continua existindo para o destaque.
    const desenho = montarEsquema(s.project, c);
    expect(desenho.recolhido).toBe(true);
    expect(desenho.pentes.length).toBeGreaterThanOrEqual(3);
    expect(desenho.fios).toHaveLength(c.ligacoesQuadro!.length);
    expect(desenho.fios.filter((f) => !f.oculto).length).toBeLessThan(40);
    const disjuntor = c.modulos!.find((m) => m.circuitoId === 'c40' && m.tipo === '1P')!;
    const caminho = caminhoDoModulo(desenho, disjuntor.id);
    const origens = desenho.fios.filter((f) => caminho.has(f.id)).flatMap((f) => [f.de, f.para]);
    expect(origens.some((id) => id === 'entrada_geral' || id === 'entrada_geral_L2')).toBe(true);
    // Só a alimentação dele: os vizinhos do mesmo pente não acendem junto.
    const vizinhos = new Set(c.modulos!.filter((m) => m.tipo === '1P' && m.id !== disjuntor.id).map((m) => `circuito_${m.circuitoId}_${m.id}_T1`));
    expect(origens.filter((id) => vizinhos.has(id))).toEqual([]);
    expect(caminho.size).toBeLessThan(25);
    expect(montarEsquema(s.project, c, { todosOsFios: true }).fios.filter((f) => !f.oculto).length).toBeGreaterThan(100);
  }, 30_000);
});
