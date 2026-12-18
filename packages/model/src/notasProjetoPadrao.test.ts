import { describe, expect, it } from 'vitest';
import { GRUPOS_NOTAS, NOTAS_PADRAO, notaConferida, notaDe } from './notasProjetoPadrao.ts';

/*
 * Ficha M70: contrato das notas de projeto. A lista literal de chaves foi copiada das seções 1 a 6 das notas
 * de projeto, na ordem do arquivo, e confere que não sobra nem falta linha. Os números são "valor típico de
 * mercado (conferir)" e os testes usam valores literais.
 */

const CHAVES = [
  'altura.tomadaBaixa',
  'altura.tomadaMedia',
  'altura.tomadaAlta',
  'altura.tomadaArCondicionado',
  'altura.interruptor',
  'altura.pontoTv',
  'altura.quadroCentro',
  'altura.arandela',
  'altura.aguaLavatorio',
  'altura.aguaPia',
  'altura.aguaTanque',
  'altura.aguaMaquina',
  'altura.aguaChuveiro',
  'altura.aguaVasoCaixa',
  'altura.torneiraJardim',
  'altura.registroGaveta',
  'altura.registroPressao',
  'altura.esgotoLavatorio',
  'altura.esgotoPia',
  'altura.esgotoTanque',
  'altura.esgotoMaquina',
  'dn.esgoto.vaso',
  'dn.esgoto.lavatorio',
  'dn.esgoto.pia',
  'dn.esgoto.tanque',
  'dn.esgoto.maquina',
  'dn.esgoto.ralo',
  'dn.af.ramalAparelho',
  'dn.af.subramal',
  'dn.af.barrilete',
  'dn.aq.ramal',
  'dn.gas.ramal',
  'dn.gas.prumada',
  'dn.vent.ramal',
  'dn.vent.coluna',
  'dn.pluvial.condutor',
  'dn.pluvial.coletor',
  'dn.inc.sprinklerRamal',
  'dn.inc.rede',
  'dn.inc.recalque',
  'dn.eletroduto.leve',
  'dn.eletroduto.alimentador',
  'decl.esgoto.ateDn75',
  'decl.esgoto.dn100ouMais',
  'decl.pluvial',
  'decl.ventilacao',
  'decl.aguaFriaQuenteGas',
  'barra.comprimentoTubo',
  'conexao.trechoMinimo',
  'eletroduto.descontoLaje',
  'eletroduto.recobrimentoParede',
  'eletroduto.maxCurvasEntreCaixas',
  'eletroduto.maxTrechoSemCaixa',
  'eletrica.maxCircuitosPorEletroduto',
  'eletrica.maxDispositivosCaixa4x2',
  'eletrica.maxDispositivosCaixa4x4',
  'eletrica.maxDispositivosCaixaOctogonal',
  'eletrica.maxCircuitosPorCaixaPassagem',
  'eletrica.raioAgruparNaCaixa',
  'circuito.tensaoPadrao',
  'circuito.potenciaPontoIluminacao',
  'circuito.potenciaPontoTug',
  'circuito.potenciaPontoTue',
  'circuito.maxPontosIluminacao',
  'circuito.maxPontosTug',
  'circuito.maxPontosTue',
  'circuito.separarMolhados',
  'incendio.extintor.raioCaminhamento',
  'incendio.extintor.alturaAlca',
  'incendio.extintor.alturaBase',
  'incendio.hidrante.alturaRegistro',
  'incendio.hidrante.alcanceMangueira',
  'incendio.mangotinho.alcance',
  'incendio.reservaTecnicaL',
  'incendio.sprinkler.espacamentoMax',
  'incendio.sprinkler.afastamentoParedeMax',
  'incendio.sprinkler.afastamentoParedeMin',
  'incendio.sprinkler.distanciaForro',
  'incendio.detector.espacamento',
  'incendio.detector.afastamentoParede',
  'incendio.acionador.altura',
  'incendio.acionador.distanciaSaida',
  'incendio.avisador.altura',
  'incendio.central.altura',
  'incendio.emergencia.altura',
  'incendio.emergencia.distanciaMax',
  'incendio.emergencia.nivelIluminacao',
  'incendio.placaSaida.altura',
  'incendio.placa.altura',
  'incendio.placa.baseMinima',
  'incendio.fuga.distanciaMax',
  'incendio.fuga.larguraMinSaida',
  'incendio.fuga.larguraMinRota',
  'incendio.gas.afastamentoPorta',
  'incendio.gas.afastamentoJanela',
  'incendio.gas.afastamentoRalo',
  'incendio.ventilacao.areaMinima',
  'incendio.suporteExtintor.alturaMin',
  'incendio.suporteExtintor.alturaMax',
];

const valorDe = (chave: string): number | undefined => NOTAS_PADRAO.find((n) => n.chave === chave)?.valor;

describe('NOTAS_PADRAO (ficha M70)', () => {
  it('tem uma linha para cada chave das seções 1 a 6, na ordem do arquivo', () => {
    expect(NOTAS_PADRAO.map((n) => n.chave)).toEqual(CHAVES);
  });

  it('não repete chave', () => {
    expect(new Set(NOTAS_PADRAO.map((n) => n.chave)).size).toBe(NOTAS_PADRAO.length);
  });

  it('todo valor é finito e não negativo, e toda linha marca conferir', () => {
    for (const nota of NOTAS_PADRAO) {
      expect(Number.isFinite(nota.valor), nota.chave).toBe(true);
      expect(nota.valor, nota.chave).toBeGreaterThanOrEqual(0);
      expect(nota.conferir).toBe(true);
      expect(nota.rotulo.trim(), nota.chave).not.toBe('');
    }
  });

  it('traz os doze valores mais usados', () => {
    expect(valorDe('altura.tomadaBaixa')).toBe(300);
    expect(valorDe('altura.tomadaMedia')).toBe(1100);
    expect(valorDe('altura.tomadaAlta')).toBe(1700);
    expect(valorDe('altura.interruptor')).toBe(1100);
    expect(valorDe('altura.quadroCentro')).toBe(1500);
    expect(valorDe('altura.aguaChuveiro')).toBe(2100);
    expect(valorDe('altura.registroGaveta')).toBe(1800);
    expect(valorDe('altura.registroPressao')).toBe(1200);
    expect(valorDe('altura.esgotoMaquina')).toBe(900);
    expect(valorDe('dn.af.ramalAparelho')).toBe(20);
    expect(valorDe('dn.aq.ramal')).toBe(22);
    expect(valorDe('dn.vent.ramal')).toBe(50);
  });

  it('traz os limites de conferência citados na ficha', () => {
    expect(valorDe('eletrica.maxCircuitosPorEletroduto')).toBe(3);
    expect(valorDe('incendio.fuga.distanciaMax')).toBe(30000);
    expect(valorDe('incendio.gas.afastamentoPorta')).toBe(1500);
    expect(valorDe('incendio.gas.afastamentoJanela')).toBe(1000);
    expect(valorDe('incendio.gas.afastamentoRalo')).toBe(1500);
    expect(valorDe('incendio.ventilacao.areaMinima')).toBe(100);
    expect(valorDe('incendio.suporteExtintor.alturaMin')).toBe(1000);
    expect(valorDe('incendio.suporteExtintor.alturaMax')).toBe(1600);
  });

  it('cada grupo é um dos grupos conhecidos, na ordem das seções', () => {
    expect(GRUPOS_NOTAS).toEqual([
      'Alturas de pontos',
      'Diâmetros mínimos por aparelho e por trecho',
      'Declividades',
      'Barras e conexões',
      'Circuitos',
      'Preventivo de incêndio',
    ]);
    for (const nota of NOTAS_PADRAO) expect(GRUPOS_NOTAS).toContain(nota.grupo);
  });
});

describe('notaDe', () => {
  it('usa o valor do projeto quando ele existe', () => {
    expect(notaDe({ notasProjeto: { 'altura.tomadaBaixa': { valor: 350 } } }, 'altura.tomadaBaixa')).toBe(350);
  });

  it('sem valor no projeto devolve o padrão', () => {
    expect(notaDe({}, 'altura.tomadaBaixa')).toBe(300);
    expect(notaDe({ notasProjeto: {} }, 'altura.tomadaBaixa')).toBe(300);
  });

  it('valor não finito cai no padrão', () => {
    expect(notaDe({ notasProjeto: { 'altura.tomadaBaixa': { valor: Number.NaN } } }, 'altura.tomadaBaixa')).toBe(300);
    expect(notaDe({ notasProjeto: { 'altura.tomadaBaixa': { valor: Number.POSITIVE_INFINITY } } }, 'altura.tomadaBaixa')).toBe(300);
  });

  it('chave desconhecida devolve NaN sem lançar', () => {
    expect(notaDe({}, 'nao.existe')).toBeNaN();
    expect(notaDe({ notasProjeto: { 'nao.existe': { valor: 5 } } }, 'nao.existe')).toBeNaN();
  });
});

describe('notaConferida', () => {
  it('devolve o selo quando a nota foi conferida', () => {
    expect(
      notaConferida(
        { notasProjeto: { 'altura.tomadaBaixa': { valor: 300, conferidoPor: 'Ana', conferidoEm: '2026-12-01' } } },
        'altura.tomadaBaixa',
      ),
    ).toEqual({ conferidoPor: 'Ana', conferidoEm: '2026-12-01' });
  });

  it('devolve undefined sem nota ou sem conferência', () => {
    expect(notaConferida({}, 'altura.tomadaBaixa')).toBeUndefined();
    expect(notaConferida({ notasProjeto: { 'altura.tomadaBaixa': { valor: 300 } } }, 'altura.tomadaBaixa')).toBeUndefined();
  });
});
