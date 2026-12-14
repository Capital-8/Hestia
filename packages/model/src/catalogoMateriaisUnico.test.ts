/**
 * 0.2.9 — catálogo ÚNICO de materiais: apelidos antigos (`mat_*`/`comp_*`) resolvem para o MESMO registro e a
 * aparência (textura, escala/veio, rugosidade e sheen) é a mesma do editor de móveis, do 3D e da exportação ao render.
 * Valores literais do catálogo (`catalogoMateriaisUnico.ts`), não calculados pelo código testado.
 */
import { describe, expect, it } from 'vitest';
import {
  ESCALA_MATERIAL_PROCEDURAL_M,
  ESCALA_TECIDO_M,
  MAPA_MATERIAL_PECA,
  idCanonicoDeMaterial,
  materialDoCatalogoUnico,
  materialProjetoDoCatalogo,
} from './catalogoMateriaisUnico.ts';
import { ACABAMENTOS_MOVEIS, materialDoAcabamento } from './familia/acabamentos.ts';
import { MATERIAIS_INSTALACOES } from './familia/materiaisInstalacoes.ts';
import { deMaterialDeComponente, deMaterialDoProjeto, paraSceneMaterial } from './materialUnico.ts';

describe('catálogo único — um id, um material', () => {
  it('apelidos antigos resolvem para o id canônico, sem renomear o id pedido', () => {
    expect(idCanonicoDeMaterial('mat_carvalho_claro')).toBe('comp_carvalho');
    expect(idCanonicoDeMaterial('comp_carvalho')).toBe('comp_carvalho');
    expect(idCanonicoDeMaterial('mat_vidro_fume')).toBe('comp_vidro_fume');
    expect(idCanonicoDeMaterial('mat_veludo')).toBe('comp_tecido_veludo');
    expect(idCanonicoDeMaterial('comp_tecido_veludo')).toBe('comp_tecido_veludo');
    expect(idCanonicoDeMaterial('material_inexistente')).toBeUndefined();

    const apelido = materialDoCatalogoUnico('mat_carvalho_claro')!;
    const canonico = materialDoCatalogoUnico('comp_carvalho')!;
    expect(apelido.id).toBe('mat_carvalho_claro');
    expect(canonico.id).toBe('comp_carvalho');
    expect(apelido.aparencia).toEqual(canonico.aparencia);
    expect(apelido.color).toBe(canonico.color);
    expect(apelido.aparencia?.textura?.imagemId).toBe('comp_carvalho');
  });

  it('o mapa de peça cobre os pares antigos e os tecidos novos', () => {
    expect(MAPA_MATERIAL_PECA.mat_carvalho_claro).toBe('comp_carvalho');
    expect(MAPA_MATERIAL_PECA.mat_laca_branca).toBe('comp_branco');
    expect(MAPA_MATERIAL_PECA.mat_granito_sao_gabriel).toBe('comp_preto_sg');
    expect(MAPA_MATERIAL_PECA.mat_couro).toBe('comp_tecido_couro');
    expect(MAPA_MATERIAL_PECA.mat_voil).toBe('comp_tecido_voil');
    expect(MAPA_MATERIAL_PECA.mat_blackout).toBe('comp_tecido_blackout');
  });

  it('todo acabamento de móvel e instalação vem do catálogo, com a mesma aparência do 3D/render', () => {
    for (const a of ACABAMENTOS_MOVEIS) {
      const m = materialDoAcabamento(a);
      const doCatalogo = materialDoCatalogoUnico(a.id)!;
      expect(m.aparencia, a.id).toEqual(doCatalogo.aparencia);
      expect(m.color, a.id).toBe(doCatalogo.color);
      expect(m.aparencia?.textura?.imagemId, a.id).toBe(a.id === 'comp_tecido_linho' ? 'basica:Fabric030' : a.id);
      const escalaEsperada =
        a.id === 'comp_tecido_linho' ? 0.45 : a.id.startsWith('comp_tecido_') ? ESCALA_TECIDO_M : ESCALA_MATERIAL_PROCEDURAL_M;
      expect(m.aparencia?.textura?.escalaMetros, a.id).toBeCloseTo(escalaEsperada, 12);
      expect(m.aparencia?.textura?.rotacao, a.id).toBe(0);
    }
    for (const inst of MATERIAIS_INSTALACOES) {
      const m = materialDoCatalogoUnico(inst.id)!;
      expect(m.color, inst.id).toBe(inst.cor);
      expect(m.gloss, inst.id).toBe(inst.gloss);
    }
  });

  it('o material PBR do projeto é o apelido canônico do acabamento', () => {
    expect(materialProjetoDoCatalogo('comp_carvalho')).toBe('mat_carvalho_claro');
    expect(materialProjetoDoCatalogo('mat_carvalho_claro')).toBe('mat_carvalho_claro');
    expect(materialProjetoDoCatalogo('comp_tecido_couro')).toBe('mat_couro');
  });
});

describe('catálogo único — tecidos com parâmetros de render', () => {
  const unico = (id: string) => deMaterialDeComponente(materialDoCatalogoUnico(id)!);

  it('veludo: sheen alto (cor, rugosidade 0,35 e intensidade 0,95) e rugosidade 0,88', () => {
    const u = unico('comp_tecido_veludo');
    expect(materialDoCatalogoUnico('comp_tecido_veludo')!.category).toBe('fabric');
    expect(u.rugosidade).toBe(0.88);
    expect(u.sheen).toEqual({ cor: '#6a4a7a', rugosidade: 0.35, intensidade: 0.95 });
    const s = paraSceneMaterial('comp_tecido_veludo', u);
    expect(s.gloss).toBeCloseTo(0.12, 6);
    expect(s.sheen).toEqual({ color: '#6a4a7a', roughness: 0.35, intensity: 0.95 });
  });

  it('couro: especular suave e relevo de poros, SEM sheen', () => {
    const m = materialDoCatalogoUnico('comp_tecido_couro')!;
    const u = unico('comp_tecido_couro');
    expect(m.category).toBe('fabric');
    expect(m.aparencia?.semSheen).toBe(true);
    expect(m.aparencia?.relevoTipo).toBe('normal');
    expect(u.rugosidade).toBe(0.48);
    expect(u.sheen).toBeUndefined();
    const s = paraSceneMaterial('comp_tecido_couro', u);
    expect(s.gloss).toBeCloseTo(0.52, 6);
    expect(s.sheen).toBeUndefined();
  });

  it('couro sintético, camurça, linho, algodão, chenille, lã, voil e blackout têm rugosidade e sheen próprios', () => {
    const esperado = [
      ['comp_tecido_couro_sintetico', 0.42, undefined],
      ['comp_tecido_camurca', 0.82, { cor: '#a08060', rugosidade: 0.6, intensidade: 0.45 }],
      ['comp_tecido_linho', 0.88, { cor: '#bfb7ab', rugosidade: 0.55, intensidade: 0.5 }],
      ['comp_tecido_algodao', 0.8, { cor: '#e8e2d6', rugosidade: 0.6, intensidade: 0.45 }],
      ['comp_tecido_chenille', 0.85, { cor: '#cbb79f', rugosidade: 0.45, intensidade: 0.8 }],
      ['comp_tecido_la', 0.88, { cor: '#b0a48f', rugosidade: 0.65, intensidade: 0.6 }],
      ['comp_tecido_voil', 0.7, { cor: '#ffffff', rugosidade: 0.7, intensidade: 0.3 }],
      ['comp_tecido_blackout', 0.92, { cor: '#3a3b40', rugosidade: 0.8, intensidade: 0.1 }],
    ] as const;
    for (const [id, rugosidade, sheen] of esperado) {
      const u = unico(id);
      expect(u.rugosidade, id).toBe(rugosidade);
      expect(u.sheen, id).toEqual(sheen);
      expect(materialDoCatalogoUnico(id)!.category, id).toBe('fabric');
    }
  });

  it('voil é marcado translúcido (opacidade 0,35) e o render recebe alphaMode blend', () => {
    const u = unico('comp_tecido_voil');
    expect(u.opacidade).toBe(0.35);
    const s = paraSceneMaterial('comp_tecido_voil', u);
    expect(s.opacity).toBe(0.35);
    expect(s.alphaMode).toBe('blend');
  });

  it('o material de projeto (mat_*) usa a MESMA receita procedural do material de peça (comp_*)', () => {
    const projeto = deMaterialDoProjeto(materialDoCatalogoUnico('mat_veludo')!);
    const peca = unico('comp_tecido_veludo');
    expect(projeto.texturas.cor).toEqual({ fonte: { tipo: 'procedural', receita: 'comp_tecido_veludo' } });
    expect(projeto.mapeamento.sizeM).toBeCloseTo(ESCALA_TECIDO_M, 12);
    expect(projeto.sheen).toEqual(peca.sheen);
    expect(projeto.rugosidade).toBe(0.88);
  });
});
