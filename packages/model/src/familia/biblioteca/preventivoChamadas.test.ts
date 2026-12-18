import { describe, expect, it } from 'vitest';
import { createEmptyProject, familiaDaBiblioteca, type Component, type Familia, type Project } from '../../index.ts';
import {
  LEGENDA_INCENDIO,
  dadosAnotacaoEmergencia,
  desenharChamadaPreventivo,
  ehFamiliaBlocoEmergencia,
  ehFamiliaPreventivoComChamada,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  numeroChamadaPreventivo,
  textoAnotacaoEmergencia,
  textoQuantitativoPreventivo,
} from '../../index.ts';

/** Famílias do preventivo usadas na cena, com os códigos literais da legenda. */
const FAMILIAS = [
  'fam_inc_extintor_pqs',
  'fam_inc_hidrante_abrigo',
  'fam_inc_hidrante_recalque',
  'fam_inc_detector_fumaca',
  'fam_inc_acionador_manual',
  'fam_inc_avisador_sonoro',
  'fam_inc_central_alarme',
  'fam_inc_bloco_emergencia',
  'fam_inc_placa_saida',
] as const;

function componente(id: string, familiaId: string, order: number, extra: Partial<Component> = {}): Component {
  return {
    id, kind: 'component', familyId: familiaId, typeId: null, levelId: 'lv_0', order,
    x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
  };
}

function cena(): Project {
  const p = createEmptyProject('preventivo');
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  p.componentFamilies = familias;
  const lista: Component[] = [
    componente('ext', 'fam_inc_extintor_pqs', 1, { typeId: 'pqs6', x: 1, y: 2 }),
    componente('bloco', 'fam_inc_bloco_emergencia', 2, { x: 3, y: 2, values: { nivelIluminacao: 30, potencia: 6, hInst: 2200 } }),
    componente('acion', 'fam_inc_acionador_manual', 3, { x: 4, y: 2 }),
    componente('aviso', 'fam_inc_avisador_sonoro', 4, { x: 5, y: 2 }),
    componente('central', 'fam_inc_central_alarme', 5, { x: 6, y: 2 }),
    componente('det', 'fam_inc_detector_fumaca', 6, { x: 7, y: 2 }),
    componente('abrigo', 'fam_inc_hidrante_abrigo', 7, { x: 8, y: 2 }),
    componente('recalque', 'fam_inc_hidrante_recalque', 8, { x: 9, y: 2 }),
    componente('placa', 'fam_inc_placa_saida', 9, { typeId: 'p300', x: 10, y: 2, values: { conteudo: 'saida_direita' } }),
  ];
  for (const c of lista) p.elements[c.id] = c;
  return p;
}

describe('legenda numerada única, chamadas e quantitativo do preventivo', () => {
  it('a legenda única numera itens e placas em sequência, sem repetir número', () => {
    const p = cena();
    const itens = itensLegendaPreventivo(p, { levelId: 'lv_0' });
    expect(itens.map((i) => i.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(itens.map((i) => i.familiaId)).toEqual([...FAMILIAS]);
    for (const i of itens) expect(numeroChamadaPreventivo(p, i.componentes[0]!)).toBe(i.numero);
    expect(itens.at(-1)?.placa?.chave).toBe('saida_direita|fotoluminescente|simples|direita|300x150');
  });

  it('todos os itens equipados da legenda recebem chamada e as placas continuam numeradas', () => {
    expect(ehFamiliaPreventivoComChamada('fam_inc_extintor_pqs')).toBe(true);
    expect(ehFamiliaPreventivoComChamada('fam_inc_bloco_emergencia')).toBe(true);
    expect(ehFamiliaPreventivoComChamada('fam_inc_placa_saida')).toBe(false);
    expect(LEGENDA_INCENDIO.length).toBe(21);
  });

  it('chamada numerada desenha círculo, traço e número; posição arrastável muda o centro', () => {
    const c = componente('ext', 'fam_inc_extintor_pqs', 1, { chamadaPlaca: { x: 4, y: 5 } });
    const d = desenharChamadaPreventivo(c, { ancora: [1, 2], escala: 100, numero: 3 });
    expect(d.centro).toEqual([4, 5]);
    expect(d.strokes).toHaveLength(2);
    expect(d.texts.some((t) => t.texto === '3' && t.at[0] === 4 && t.at[1] === 5)).toBe(true);
    const automatico = desenharChamadaPreventivo(componente('ext2', 'fam_inc_extintor_pqs', 1), { ancora: [1, 2], escala: 100, numero: 1 });
    expect(automatico.centro).toEqual([2, 2.6]);
  });

  it('anotação do bloco de emergência: NI/P/H editável, liga/desliga e texto nos idiomas', () => {
    const p = cena();
    const bloco = p.elements['bloco'] as Component;
    const familia = p.componentFamilies!['fam_inc_bloco_emergencia']!;
    expect(ehFamiliaBlocoEmergencia(familia)).toBe(true);
    const env = { nivelIluminacao: 30, potencia: 6, hInst: 2200, mostrarAnotacao: true };
    const d = dadosAnotacaoEmergencia(familia, env, 'pt')!;
    expect(d).toEqual({ nivelLx: 30, potenciaW: 6, alturaM: 2.2, mostrar: true });
    expect(textoAnotacaoEmergencia(d, 'pt')).toBe('NI: 30 lx · P: 6 W · H: 2,20 m');
    expect(textoAnotacaoEmergencia(d, 'en')).toBe('NI: 30 lx · P: 6 W · H: 2.20 m');
    const desligado = dadosAnotacaoEmergencia(familia, { ...env, mostrarAnotacao: false }, 'pt')!;
    expect(desligado.mostrar).toBe(false);
    const des = desenharChamadaPreventivo(bloco, { ancora: [3, 2], escala: 100, numero: 2, anotacao: textoAnotacaoEmergencia(d, 'pt') });
    expect(des.textoAnotacao?.texto).toBe('NI: 30 lx · P: 6 W · H: 2,20 m');
  });

  it('quantitativo usa o mesmo número da legenda e soma placas e tubo', () => {
    const p = cena();
    p.elements['tubo'] = componente('tubo', 'fam_tubo_inc', 10, { typeId: 'dn65', values: { L: 12500, DN: 65 } });
    p.elements['placa2'] = componente('placa2', 'fam_inc_placa_saida', 11, { typeId: 'p300', x: 11, y: 2, values: { conteudo: 'saida_direita' } });
    const linhas = linhasQuantitativoPreventivo(p, 'pt');
    const placa = linhas.find((l) => l.tipoId === 'combinacao');
    expect(placa).toMatchObject({ numero: 9, quantidade: 2 });
    const ext = linhas.find((l) => l.familiaId === 'fam_inc_extintor_pqs');
    expect(ext).toMatchObject({ numero: 1, tipoId: 'pqs6', quantidade: 1 });
    const tubo = linhas.find((l) => l.familiaId === 'fam_tubo_inc');
    expect(tubo).toMatchObject({ rotulo: 'Tubo de incêndio DN 65', quantidade: 12.5, unidade: 'm' });
    expect(textoQuantitativoPreventivo(linhas)).toContain('Total de peças: 10');
  });
});
