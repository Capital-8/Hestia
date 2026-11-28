import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  familiaDaBiblioteca,
  ILUMINACAO,
  isComponent,
  ProjectStore,
  resolverFonteDeLuz,
  type Component,
  type Familia,
} from '@hestia/model';
import {
  aplicarCorDifusor,
  aplicarLampadaVisivel,
  aplicarLuzDaInstancia,
  aplicarPerfilDeLuz,
  aplicarValorDeFotometria,
  camposDaFotometria,
  dimmerEmPorcento,
  importarArquivoIes,
  limparArquivoIes,
  luzDaInstanciaDe,
  luzesDosComponentes,
  porcentoParaDimmer,
  validarLuzDaInstancia,
  validarValorDeFotometria,
} from './componentFotometria.ts';

/*
 * Ficha L4 (`LUMINARIA §1`, §2 e §4): painel Fotometria. As faixas são as mesmas de `resolverFonteDeLuz` (fluxo > 0 e
 * ≤ 1.000.000 lm; Kelvin 1.000 a 12.000; cones até 180° com interno < externo; medidas > 0 mm). Valores literais.
 */

const familia = (id: string): Familia => familiaDaBiblioteca(id)!;
const spot = (): Familia => familia('fam_luz_spot_embutir');
const painelLed = (): Familia => familia('fam_luz_painel_led');
const pendente = (): Familia => familia('fam_luz_pendente');
const fita = (): Familia => familia('fam_luz_fita_led');

/** Projeto com a família gravada e uma instância dela no nível 0. */
function projetoCom(f: Familia): { store: ProjectStore; componente: Component } {
  const store = new ProjectStore(createEmptyProject('fotometria'));
  store.exec({ type: 'upsertFamily', family: structuredClone(f) });
  const componente: Component = {
    id: 'cm1',
    kind: 'component',
    familyId: f.id,
    typeId: null,
    levelId: store.project.levels[0]!.id,
    order: 0,
    x: 0,
    y: 0,
    z: 0,
    rotation: 0,
    mirrored: false,
    mark: 'L1',
  };
  store.exec({ type: 'addComponent', component: componente });
  return { store, componente };
}

const valuesDe = (store: ProjectStore, id = 'cm1'): Component['values'] => {
  const e = store.project.elements[id];
  if (!isComponent(e)) throw new Error('instância não encontrada');
  return e.values;
};

describe('campos da Fotometria por tipo de fonte', () => {
  it('spot de embutir: fluxo, temperatura, os dois cones e sombra (sem medidas)', () => {
    const campos = camposDaFotometria(spot().luz!);
    expect(campos.map((c) => c.chave)).toEqual(['luz.fluxoLm', 'luz.kelvin', 'luz.coneInterno', 'luz.coneExterno']);
    expect(campos.map((c) => c.unidade)).toEqual(['lm', 'K', '°', '°']);
    expect(campos[0]).toMatchObject({ rotulo: 'mov_luz_fluxo', min: 1, max: 1_000_000 });
    expect(campos[1]).toMatchObject({ min: 1000, max: 12000 });
    // O cone interno é "menor que o externo" (45°) e o externo "maior que o interno" (25°).
    expect(campos[2]?.limite).toEqual({ tipo: 'menor', v: 45 });
    expect(campos[3]?.limite).toEqual({ tipo: 'maior', v: 25 });
  });

  it('painel LED (área retângulo): fluxo, temperatura, largura e altura em mm', () => {
    const campos = camposDaFotometria(painelLed().luz!);
    expect(campos.map((c) => c.chave)).toEqual(['luz.fluxoLm', 'luz.kelvin', 'luz.largura', 'luz.altura']);
    expect(campos.slice(2).map((c) => c.unidade)).toEqual(['mm', 'mm']);
    // 3200 lm e 4000 K são os valores de catálogo do painel.
    expect(painelLed().luz).toMatchObject({ fluxoLm: 3200, cor: { modo: 'kelvin', kelvin: 4000 }, tamanhoMm: { largura: 600, altura: 600 } });
  });

  it('pendente (pontual esfera) mostra o raio em vez da altura; fita LED (linha) só a largura', () => {
    expect(camposDaFotometria(pendente().luz!).map((c) => c.chave)).toEqual(['luz.fluxoLm', 'luz.kelvin', 'luz.largura', 'luz.raio']);
    expect(camposDaFotometria(fita().luz!).map((c) => c.chave)).toEqual(['luz.fluxoLm', 'luz.kelvin', 'luz.largura']);
  });
});

describe('limites da Fotometria (literais da LUMINARIA §2)', () => {
  it('fluxo: aceita 1 e 1.000.000 lm; recusa 0, negativo e 1.000.001', () => {
    const luz = spot().luz!;
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', 1200)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', 1)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', 1_000_000)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', 0)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', -5)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(luz, 'luz.fluxoLm', 1_000_001)).toEqual({ ok: false, motivo: 'fora' });
  });

  it('temperatura: 1.000 e 12.000 K passam; 999 e 12.001 são fora da faixa', () => {
    const luz = spot().luz!;
    expect(validarValorDeFotometria(luz, 'luz.kelvin', 1000)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.kelvin', 12000)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.kelvin', 999)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(luz, 'luz.kelvin', 12001)).toEqual({ ok: false, motivo: 'fora' });
  });

  it('cones: interno 45° com externo 45° recusa pelo par; 200° recusa pela faixa', () => {
    const luz = spot().luz!;
    expect(validarValorDeFotometria(luz, 'luz.coneInterno', 30)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.coneInterno', 45)).toEqual({ ok: false, motivo: 'cone' });
    expect(validarValorDeFotometria(luz, 'luz.coneExterno', 20)).toEqual({ ok: false, motivo: 'cone' });
    expect(validarValorDeFotometria(luz, 'luz.coneExterno', 60)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.coneExterno', 200)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(luz, 'luz.coneInterno', 0)).toEqual({ ok: false, motivo: 'fora' });
  });

  it('medidas em mm só aceitam valor maior que zero; sombra só aceita booleano', () => {
    const luz = painelLed().luz!;
    expect(validarValorDeFotometria(luz, 'luz.largura', 1200)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.largura', 0)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(luz, 'luz.altura', -1)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarValorDeFotometria(spot().luz!, 'luz.raio', 30)).toEqual({ ok: false, motivo: 'invalido' });
    expect(validarValorDeFotometria(luz, 'luz.sombra', false)).toEqual({ ok: true });
    expect(validarValorDeFotometria(luz, 'luz.sombra', 0 as unknown as boolean)).toEqual({ ok: false, motivo: 'invalido' });
  });
});

describe('gravação em Component.values', () => {
  it('fluxo e temperatura vão para values e a resolução da instância os enxerga', () => {
    const { store } = projetoCom(spot());
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.fluxoLm', 1200)).toEqual({ ok: true });
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.kelvin', 5000)).toEqual({ ok: true });
    expect(valuesDe(store)).toMatchObject({ 'luz.fluxoLm': 1200, 'luz.kelvin': 5000 });
    expect(resolverFonteDeLuz(spot(), valuesDe(store))).toMatchObject({ fluxoLm: 1200, cor: { kelvin: 5000 } });
    // O resto da fonte continua o da família.
    expect(resolverFonteDeLuz(spot(), valuesDe(store)).conesGraus).toEqual({ interno: 25, externo: 45 });
  });

  it('valor fora da faixa não grava nada (o values fica como estava)', () => {
    const { store } = projetoCom(spot());
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.fluxoLm', 0)).toEqual({ ok: false, motivo: 'fora' });
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.kelvin', 900)).toEqual({ ok: false, motivo: 'fora' });
    expect(valuesDe(store)).toBeUndefined();
  });

  it('sombra e cones: desligar a sombra e abrir o feixe em 30°/60°', () => {
    const { store } = projetoCom(spot());
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.sombra', false)).toEqual({ ok: true });
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.coneInterno', 30)).toEqual({ ok: true });
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.coneExterno', 60)).toEqual({ ok: true });
    const luz = resolverFonteDeLuz(spot(), valuesDe(store));
    expect(luz.projetaSombra).toBe(false);
    expect(luz.conesGraus).toEqual({ interno: 30, externo: 60 });
    // Inverter o par é recusado e o par válido anterior fica.
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.coneExterno', 20)).toEqual({ ok: false, motivo: 'cone' });
    expect(resolverFonteDeLuz(spot(), valuesDe(store)).conesGraus).toEqual({ interno: 30, externo: 60 });
  });

  it('reset (null) remove a chave e volta ao valor da família; desfazer repõe', () => {
    const { store } = projetoCom(painelLed());
    aplicarValorDeFotometria(store, ['cm1'], 'luz.largura', 1200);
    expect(resolverFonteDeLuz(painelLed(), valuesDe(store)).tamanhoMm).toEqual({ largura: 1200, altura: 600 });
    expect(aplicarValorDeFotometria(store, ['cm1'], 'luz.largura', null)).toEqual({ ok: true });
    expect(valuesDe(store)).toBeUndefined();
    expect(resolverFonteDeLuz(painelLed(), valuesDe(store)).tamanhoMm).toEqual({ largura: 600, altura: 600 });
  });

  it('luzesDosComponentes devolve a fonte efetiva de cada instância selecionada', () => {
    const { store } = projetoCom(spot());
    aplicarValorDeFotometria(store, ['cm1'], 'luz.fluxoLm', 950);
    const componente = store.project.elements.cm1 as Component;
    expect(luzesDosComponentes(spot(), [componente]).map((l) => l.fluxoLm)).toEqual([950]);
  });

  it('as oito famílias da categoria expõem campos de Fotometria', () => {
    for (const f of ILUMINACAO) {
      expect(f.luz, f.id).toBeDefined();
      const campos = camposDaFotometria(f.luz!);
      expect(campos[0]?.chave, f.id).toBe('luz.fluxoLm');
      expect(campos.length, f.id).toBeGreaterThanOrEqual(2);
    }
  });
});

describe('liga/desliga e intensidade da instância (W67)', () => {
  it('padrão da instância sem os campos: acesa e dimmer 1 (100%)', () => {
    const { store } = projetoCom(spot());
    const c = store.project.elements.cm1 as Component;
    expect(luzDaInstanciaDe(c)).toEqual({ acesa: true, dimmer: 1 });
  });

  it('porcentagem do deslizador: 0,5 → 50%; 0,354 → 35%; 35 → 0,35; fora da faixa grampeia', () => {
    expect(dimmerEmPorcento(0.5)).toBe(50);
    expect(dimmerEmPorcento(0.354)).toBe(35);
    expect(dimmerEmPorcento(1.5)).toBe(100);
    expect(dimmerEmPorcento(-1)).toBe(0);
    expect(porcentoParaDimmer(35)).toBe(0.35);
    expect(porcentoParaDimmer(100)).toBe(1);
    expect(porcentoParaDimmer(150)).toBe(1);
    expect(porcentoParaDimmer(-5)).toBe(0);
  });

  it('validação: liga/desliga só booleano; dimmer só número finito de 0 a 1', () => {
    expect(validarLuzDaInstancia('lightOn', false)).toEqual({ ok: true });
    expect(validarLuzDaInstancia('lightOn', 1 as unknown as boolean)).toEqual({ ok: false, motivo: 'invalido' });
    expect(validarLuzDaInstancia('lightDimmer', 0)).toEqual({ ok: true });
    expect(validarLuzDaInstancia('lightDimmer', 1)).toEqual({ ok: true });
    expect(validarLuzDaInstancia('lightDimmer', 0.5)).toEqual({ ok: true });
    expect(validarLuzDaInstancia('lightDimmer', -0.1)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarLuzDaInstancia('lightDimmer', 1.1)).toEqual({ ok: false, motivo: 'fora' });
    expect(validarLuzDaInstancia('lightDimmer', Number.NaN)).toEqual({ ok: false, motivo: 'invalido' });
  });

  it('desligar e reduzir a 50% grava na instância e desfazer volta ao padrão', () => {
    const { store } = projetoCom(spot());
    expect(aplicarLuzDaInstancia(store, ['cm1'], 'lightOn', false)).toEqual({ ok: true });
    expect(aplicarLuzDaInstancia(store, ['cm1'], 'lightDimmer', 0.5)).toEqual({ ok: true });
    expect(store.project.elements.cm1).toMatchObject({ lightOn: false, lightDimmer: 0.5 });
    store.undo();
    store.undo();
    expect(luzDaInstanciaDe(store.project.elements.cm1 as Component)).toEqual({ acesa: true, dimmer: 1 });
  });

  it('valor recusado não grava e componente sem bloco luz é ignorado', () => {
    const { store } = projetoCom(spot());
    expect(aplicarLuzDaInstancia(store, ['cm1'], 'lightDimmer', 1.2)).toEqual({ ok: false, motivo: 'fora' });
    expect(store.project.elements.cm1).not.toHaveProperty('lightDimmer');
    // Família de móvel (sem `luz`): a instância não recebe os campos.
    store.exec({ type: 'upsertFamily', family: structuredClone(familia('fam_banqueta')) });
    store.exec({ type: 'updateComponent', id: 'cm1', patch: { familyId: 'fam_banqueta' } });
    expect(aplicarLuzDaInstancia(store, ['cm1'], 'lightOn', false)).toEqual({ ok: true });
    expect(store.project.elements.cm1).not.toHaveProperty('lightOn');
  });
});

describe('G-luminarias — perfil IES, arquivo .ies, lâmpada visível e difusor', () => {
  const IES_VALIDO = 'IESNA:LM-63-2002\nTILT=NONE\n1 1000 1 2 1 1 1 0 0 0\n1 1 10\n0 90\n0\n1000 100\n';

  it('grava e desfaz perfil embutido, lâmpada visível e cor do difusor', () => {
    const { store } = projetoCom(spot());
    expect(aplicarPerfilDeLuz(store, ['cm1'], 'wall_washer')).toEqual({ ok: true });
    expect(aplicarLampadaVisivel(store, ['cm1'], true)).toEqual({ ok: true });
    expect(aplicarCorDifusor(store, ['cm1'], '#ffeedd')).toEqual({ ok: true });
    expect(valuesDe(store)).toMatchObject({
      'luz.perfil': 'wall_washer',
      'luz.lampadaVisivel': true,
      'luz.corDifusor': '#ffeedd',
    });

    expect(aplicarCorDifusor(store, ['cm1'], 'invalido')).toEqual({ ok: false, motivo: 'invalido' });
    expect(aplicarPerfilDeLuz(store, ['cm1'], 'inexistente' as never)).toEqual({ ok: false, motivo: 'invalido' });

    store.undo();
    store.undo();
    store.undo();
    expect(valuesDe(store)).toBeUndefined();
  });

  it('importar .ies válido sobrescreve perfil e limpar restaura; .ies inválido não altera o projeto', () => {
    const { store } = projetoCom(spot());
    expect(aplicarPerfilDeLuz(store, ['cm1'], 'spot_fechado')).toEqual({ ok: true });
    expect(importarArquivoIes(store, ['cm1'], 'spot.ies', 'conteudo-invalido').ok).toBe(false);
    expect(valuesDe(store)).toMatchObject({ 'luz.perfil': 'spot_fechado' });

    expect(importarArquivoIes(store, ['cm1'], 'custom.ies', IES_VALIDO)).toEqual({ ok: true });
    expect(valuesDe(store)).toMatchObject({ 'luz.iesNome': 'custom.ies', 'luz.iesTexto': IES_VALIDO });
    expect(valuesDe(store)?.['luz.perfil']).toBeUndefined();

    limparArquivoIes(store, ['cm1']);
    expect(valuesDe(store)).toBeUndefined();
  });
});
