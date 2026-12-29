import { FAMILIA_ARMARIO, dimensoesEstofado, inflarEstofado, type OpcoesEstofadoInflar } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { FamiliaEstofadoDialogo } from './FamiliaEstofadoDialogo.tsx';
import { corDoMaterialEstofado, rasterizarEstofado } from './FamiliaEstofadoPrevia.tsx';
import { PARAMETROS_ESTOFADO_PADRAO, criarEstofadoNoEditor } from './familiaEstofado.ts';
import { useFamilia } from './familiaStore.ts';

const familia = (): typeof FAMILIA_ARMARIO => ({ ...structuredClone(FAMILIA_ARMARIO), categoria: 'marcenaria' });

const OPCOES_COLCHAO: OpcoesEstofadoInflar = {
  contorno: 'retangulo',
  larguraM: 0.5,
  profundidadeM: 0.5,
  espessuraBordaM: 0.12,
  pressaoM: 0.04,
  pressaoBaseM: 0,
  vincoBorda: 0.8,
  divisoes: 12,
  raioCantoM: 0.06,
  vivo: true,
  vivoDiametroM: 0.008,
  vivoMaterial: 'comp_tecido_couro',
  costuraRebaixadaM: 0.004,
  gomosLargura: 3,
  gomosProfundidadeM: 0.012,
  pesponto: true,
  pespontoPassoM: 0.015,
  pespontoMaterial: 'comp_tecido_linho',
};

interface ResumoImagem {
  cobertura: number;
  opacos: number;
  media: [number, number, number];
  luminancias: Set<number>;
  contrasteLocal: number;
}

function resumir(largura: number, altura: number, pixels: Uint8ClampedArray): ResumoImagem {
  let cobertura = 0;
  let opacos = 0;
  let r = 0, g = 0, b = 0;
  const luminancias = new Set<number>();
  let contrasteLocal = 0;
  for (let y = 1; y < altura - 1; y++) {
    for (let x = 1; x < largura - 1; x++) {
      const o = (y * largura + x) * 4;
      if (pixels[o + 3] === 0) continue;
      cobertura++;
      if (pixels[o + 3] === 255) opacos++;
      r += pixels[o]!;
      g += pixels[o + 1]!;
      b += pixels[o + 2]!;
      const lum = Math.round(0.299 * pixels[o]! + 0.587 * pixels[o + 1]! + 0.114 * pixels[o + 2]!);
      luminancias.add(lum);
      const direito = (((y) * largura + x + 1) * 4);
      const baixo = (((y + 1) * largura + x) * 4);
      if (pixels[direito + 3]! > 0) {
        const l2 = 0.299 * pixels[direito]! + 0.587 * pixels[direito + 1]! + 0.114 * pixels[direito + 2]!;
        if (Math.abs(lum - l2) > 12) contrasteLocal++;
      }
      if (pixels[baixo + 3]! > 0) {
        const l2 = 0.299 * pixels[baixo]! + 0.587 * pixels[baixo + 1]! + 0.114 * pixels[baixo + 2]!;
        if (Math.abs(lum - l2) > 12) contrasteLocal++;
      }
    }
  }
  const n = Math.max(1, cobertura);
  return { cobertura, opacos, media: [r / n, g / n, b / n], luminancias, contrasteLocal };
}

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(familia());
  useFamilia.getState().ocultar();
  useFamilia.getState().set({ dialogo: 'estofado' });
});

describe('prévia do estofado: superfície lisa, material escolhido e detalhes visíveis', () => {
  it('a prévia usa a cor do material escolhido, sem vermelho/azul fixo nem transparência', () => {
    const malha = inflarEstofado(OPCOES_COLCHAO);
    const dims = dimensoesEstofado(OPCOES_COLCHAO);
    const linho = rasterizarEstofado(malha, dims, corDoMaterialEstofado('comp_tecido_linho'), 320, 240);
    const couro = rasterizarEstofado(malha, dims, corDoMaterialEstofado('comp_tecido_couro'), 320, 240);
    expect(corDoMaterialEstofado('comp_tecido_linho')).toBe('#bfb7ab');
    expect(corDoMaterialEstofado('comp_tecido_couro')).toBe('#6b4a35');
    expect(corDoMaterialEstofado('mat_estofado')).toBe('#e6dfd3');
    const a = resumir(320, 240, linho.pixels);
    const b = resumir(320, 240, couro.pixels);
    expect(a.cobertura).toBeGreaterThan(12000);
    expect(a.opacos).toBe(a.cobertura);
    expect(b.cobertura).toBeGreaterThan(12000);
    // Linho é claro e quente (R > G > B); couro é bem mais escuro.
    expect(a.media[0]).toBeGreaterThan(a.media[1]);
    expect(a.media[1]).toBeGreaterThan(a.media[2]);
    expect(a.media[0]).toBeGreaterThan(140);
    expect(b.media[0]).toBeLessThan(a.media[0] - 35);
    // Muitos tons: sombreamento suave contínuo, não facetas chapadas com linhas de triângulo.
    expect(a.luminancias.size).toBeGreaterThan(60);
  });

  it('pressão, gomos, costura, vivo e pesponto aparecem como variação visível na prévia', () => {
    const malhaPlana = inflarEstofado({
      contorno: 'retangulo', larguraM: 0.5, profundidadeM: 0.5, espessuraBordaM: 0.12,
      pressaoM: 0, vincoBorda: 0, divisoes: 12, raioCantoM: 0.06,
    });
    const malhaDetalhada = inflarEstofado(OPCOES_COLCHAO);
    const dimsPlana = dimensoesEstofado({
      contorno: 'retangulo', larguraM: 0.5, profundidadeM: 0.5, espessuraBordaM: 0.12,
      pressaoM: 0, vincoBorda: 0, divisoes: 12, raioCantoM: 0.06,
    });
    const dimsDetalhada = dimensoesEstofado(OPCOES_COLCHAO);
    const plana = resumir(320, 240, rasterizarEstofado(malhaPlana, dimsPlana, '#bfb7ab', 320, 240).pixels);
    const detalhada = resumir(320, 240, rasterizarEstofado(malhaDetalhada, dimsDetalhada, '#bfb7ab', 320, 240).pixels);
    expect(detalhada.contrasteLocal).toBeGreaterThan(plana.contrasteLocal * 1.35 + 120);
    expect(detalhada.luminancias.size).toBeGreaterThan(plana.luminancias.size + 10);
  });

  it('o diálogo mostra as medidas e os sete idiomas continuam completos', () => {
    const html = renderToStaticMarkup(createElement(FamiliaEstofadoDialogo));
    expect(html).toContain('500 × 500 × 180 mm');
    expect(html).toContain('aria-label="Prévia 3D do estofado"');
    for (const idioma of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[idioma] as unknown as Record<string, string | undefined>;
      expect(dic['fam_est_previa']?.trim(), idioma).toBeTruthy();
    }
  });

  it('o corpo criado leva o material escolhido para a família e para a resolução', () => {
    expect(criarEstofadoNoEditor(PARAMETROS_ESTOFADO_PADRAO, 'Assento de couro', 'comp_tecido_couro')).toBeNull();
    const corpo = useFamilia.getState().familia().corpos?.[0];
    expect(corpo?.material).toBe('comp_tecido_couro');
    expect(corpo?.forma.tipo).toBe('malhaEditavel');
  });
});
