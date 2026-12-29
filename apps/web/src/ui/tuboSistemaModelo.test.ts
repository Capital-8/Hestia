import { TIPOS_TUBULACAO } from '@hestia/engine';
import { describe, expect, it } from 'vitest';
import { dnInicialDoSistema, SISTEMAS_DO_TUBO, sistemaDoTubo, sistemasComTipo, tiposDoSistema, tuboPadraoDoSistema } from './tuboSistemaModelo.ts';

/* Seletor "Sistema" do painel do Tubo (ficha M31), parte pura. */

describe('sistemas do Tubo', () => {
  it('só entram sistemas que têm tipo, sem eletroduto nem eletrocalha', () => {
    const doms = sistemasComTipo().map((s) => s.dominio);
    expect(doms).toEqual(['esgoto', 'agua_fria', 'agua_quente', 'ventilacao', 'pluvial', 'gas', 'incendio', 'ar_insuflamento']);
    expect(doms).not.toContain('eletroduto');
    expect(SISTEMAS_DO_TUBO.length).toBe(8);
  });

  it('o tipo padrão do esgoto é o primeiro da tabela (Krona) e o da ventilação é o novo', () => {
    expect(tuboPadraoDoSistema('esgoto')).toBe('fam_pvc_esgoto_tubo_corte');
    expect(tuboPadraoDoSistema('ventilacao')).toBe('fam_tubo_vent');
    expect(tuboPadraoDoSistema('eletrica_forca')).toBeUndefined();
  });

  it('a família de tubo diz o sistema; família sem tipo cai no esgoto', () => {
    expect(sistemaDoTubo('fam_pvc_soldavel_tubo_corte')).toBe('agua_fria');
    expect(sistemaDoTubo('fam_tubo_gas')).toBe('gas');
    expect(sistemaDoTubo('fam_qualquer')).toBe('esgoto');
    expect(sistemaDoTubo(undefined)).toBe('esgoto');
    expect(sistemaDoTubo('fam_eletrica_tubo_corte')).toBe('esgoto');
  });
});

describe('DN inicial do sistema', () => {
  const tipo = (dominio: Parameters<typeof tiposDoSistema>[0]) => tiposDoSistema(dominio)[0];
  it('esgoto começa em DN 100 e pluvial também', () => {
    expect(dnInicialDoSistema('esgoto', tipo('esgoto'), 50)).toBe(100);
    expect(dnInicialDoSistema('pluvial', tipo('pluvial'), 50)).toBe(100);
  });
  it('o DN da tabela que o tipo não oferece cai na primeira bitola do tipo', () => {
    // CONFERIR: água quente 22 existe; gás 20 existe; incêndio 50 existe; sem bitola de tabela cai na primeira.
    expect(dnInicialDoSistema('agua_quente', tipo('agua_quente'), 99)).toBe(22);
    const fake = { ...TIPOS_TUBULACAO[0]!, bitolas: [16, 32] };
    expect(dnInicialDoSistema('gas', fake, 99)).toBe(16);
  });
  it('tipo sem lista de bitolas devolve o da tabela, ou o atual se a tabela não tem', () => {
    const livre = { ...TIPOS_TUBULACAO[0]!, bitolas: null };
    expect(dnInicialDoSistema('esgoto', livre, 50)).toBe(100);
    expect(dnInicialDoSistema('eletrica_forca', livre, 50)).toBe(50);
  });
});
