import { describe, expect, it } from 'vitest';
import { DESENHOS_ELETRICOS_PADRAO, desenhosEletricosPadrao } from './conjuntoEletricoPadrao.ts';
import {
  LIMITES_CONJUNTO_SIMBOLOS,
  conjuntoPadraoDoPrograma,
  exportarConjuntoSimbolos,
  importarConjuntoSimbolos,
  normalizarConjunto,
  normalizarDesenho,
  primitivoPadrao,
  type ConjuntoSimbolos,
  type DesenhoSimbolo,
} from './conjuntosSimbolos.ts';

const CHAVES = [
  'fam_tomada_2p_t#baixa', 'fam_tomada_2p_t#media', 'fam_tomada_2p_t#alta',
  'fam_tomada_dupla#baixa', 'fam_tomada_dupla#media', 'fam_tomada_dupla#alta',
  'fam_tomada_especifica#baixa', 'fam_tomada_especifica#media', 'fam_tomada_especifica#alta',
  'fam_interruptor_simples', 'fam_interruptor_paralelo', 'fam_ponto_tv', 'fam_sensor_presenca',
  'fam_caixa_passagem', 'fam_quadro_distribuicao_eletrico', 'fam_quadro_distribuicao_eletrico#sobrepor', 'fam_quadro_distribuicao_eletrico#geral', 'fam_quadro_distribuicao_eletrico#geral-sobrepor',
  'fam_luminaria_plafon_redondo', 'fam_luminaria_pendente', 'fam_luminaria_spot_embutido',
  'fam_luminaria_painel_led_quadrado', 'fam_luminaria_linear', 'fam_luminaria_painel_led_retangular',
  'fam_luminaria_arandela',
  'fam_interruptor_simples#duplo', 'fam_interruptor_simples#triplo', 'fam_interruptor_paralelo#intermediario',
  'fam_interruptor_tomada', 'fam_tomada_piso', 'fam_caixa_passagem_piso',
  'fam_botao_campainha_parede', 'fam_botao_campainha_piso', 'fam_campainha', 'fam_cigarra',
  'fam_quadro_geral', 'fam_caixa_telefone', 'fam_medidor', 'fam_ponto_luz_emergencia',
  'fam_refletor', 'fam_lampada_sinalizacao', 'fam_minuteria', 'fam_saida_som_teto',
  'fam_saida_som_parede', 'fam_relogio_teto', 'fam_relogio_parede',
  'fam_caixa_4x2', 'fam_luz_spot_embutir', 'fam_luz_plafon', 'fam_luz_piso',
  'fam_luz_pendente', 'fam_luz_painel_led', 'fam_luz_arandela', 'fam_luz_fita_led', 'fam_luz_lustre',
  'fam_ponto_dados', 'fam_ponto_telefone',
  'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua',
  'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_mangotinho', 'fam_inc_hidrante_recalque',
  'fam_inc_detector_fumaca', 'fam_inc_detector_temperatura', 'fam_inc_acionador_manual',
  'fam_inc_avisador_sonoro', 'fam_inc_central_alarme', 'fam_inc_bloco_emergencia',
  'fam_inc_suporte_extintor', 'fam_inc_suporte_extintor#parede', 'fam_inc_suporte_extintor#piso',
  'fam_interruptor_duplo', 'fam_interruptor_triplo',
] as const;

const escritorio = (): ConjuntoSimbolos => {
  const base = conjuntoPadraoDoPrograma();
  return { id: 'c1', nome: 'Escritório', origem: 'escritorio', escala: 'papel', desenhos: base.desenhos };
};

describe('desenhos elétricos do padrão', () => {
  it('o padrão do programa usa papel e tem todas as chaves pedidas, com nomes não vazios', () => {
    const padrao = conjuntoPadraoDoPrograma();
    expect(padrao.escala).toBe('papel');
    expect(padrao.desenhos).toBe(DESENHOS_ELETRICOS_PADRAO);
    expect(Object.keys(padrao.desenhos)).toHaveLength(85);
    for (const chave of CHAVES) {
      const d = padrao.desenhos[chave];
      expect(d, chave).toBeDefined();
      expect(d!.nome.trim().length, chave).toBeGreaterThan(0);
    }
    expect(desenhosEletricosPadrao()).toEqual(DESENHOS_ELETRICOS_PADRAO);
  });

  it('cada desenho normaliza dentro dos limites do conjunto e não perde nada', () => {
    expect(Object.keys(DESENHOS_ELETRICOS_PADRAO).length).toBeLessThanOrEqual(LIMITES_CONJUNTO_SIMBOLOS.desenhos);
    for (const [chave, d] of Object.entries(DESENHOS_ELETRICOS_PADRAO)) {
      expect(d.primitivos.length, chave).toBeGreaterThan(0);
      expect(d.primitivos.length, chave).toBeLessThanOrEqual(LIMITES_CONJUNTO_SIMBOLOS.primitivos);
      expect(d.nome.length, chave).toBeLessThanOrEqual(LIMITES_CONJUNTO_SIMBOLOS.nome);
      for (const p of d.primitivos) {
        if (p.tipo === 'preenchimento') expect(p.pontos.length, chave).toBeGreaterThanOrEqual(3);
        if (p.tipo === 'texto') expect(p.altura, chave).toBe(1.8);
      }
      expect(normalizarDesenho(d, chave), chave).toEqual(d);
    }
  });

  it('exporta e importa o conjunto padrão sem perda', () => {
    const original = escritorio();
    const lido = importarConjuntoSimbolos(exportarConjuntoSimbolos(original));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.conjunto).toEqual(normalizarConjunto(original));
    expect(lido.conjunto.desenhos).toEqual(original.desenhos);
  });

  it('preenchimento e âncora são opcionais, normalizados e exportados', () => {
    const desenho: DesenhoSimbolo = {
      id: 'desenho_x', nome: 'X', vistas: ['planta'], plano: 'xy', ancora: 'fundo-centro',
      primitivos: [
        { tipo: 'preenchimento', pontos: [[0, 0], [10, 0], [0, 10]] },
        { tipo: 'texto', posicao: [0, 0], texto: 'X', altura: 1.8 },
      ],
    };
    const c: ConjuntoSimbolos = { id: 'cx', nome: 'X', origem: 'escritorio', escala: 'papel', desenhos: { fam_x: desenho } };
    const lido = importarConjuntoSimbolos(exportarConjuntoSimbolos(c));
    expect(lido.ok).toBe(true);
    if (lido.ok) expect(lido.conjunto.desenhos.fam_x).toEqual(desenho);

    expect(primitivoPadrao('preenchimento').tipo).toBe('preenchimento');
    expect(normalizarDesenho({ ...desenho, primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [1, 0]] }] }, 'fam_x')).toBeNull();
    expect(normalizarDesenho({ ...desenho, primitivos: [{ tipo: 'preenchimento', pontos: [[0, 0], [1, 0], [0, 'x']] }] }, 'fam_x')).toBeNull();
    const comAncoraInvalida = normalizarDesenho({ ...desenho, ancora: 'desconhecida' }, 'fam_x');
    expect(comAncoraInvalida?.ancora).toBeUndefined();
    expect(comAncoraInvalida?.primitivos).toEqual(desenho.primitivos);
  });
});
