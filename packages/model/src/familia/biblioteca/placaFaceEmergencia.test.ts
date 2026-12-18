import { beforeEach, describe, expect, it } from 'vitest';
import { LANGS, type Lang } from '../../i18n.ts';
import {
  CONTEUDOS_FACE_EMERGENCIA,
  CORES_PLACA,
  faceParaSvg,
  facePlaca,
  facePlacaCacheStats,
  facePlacaPartes,
  limparCacheFacePlaca,
  temGlifoPlaca,
  textoPadraoPlaca,
  type ConteudoFaceEmergencia,
  type FormaFace,
} from './placaFace.ts';
import { caixaDasFormas } from './placaFaceGeom.ts';
import {
  createEmptyProject,
  dadosPlacaDoComponente,
  desenharPlacaPlanta,
  familiaDaBiblioteca,
  itensLegendaPreventivo,
  linhasQuantitativoPreventivo,
  type Component,
  type Project,
} from '../../index.ts';

const TEXTOS: Record<ConteudoFaceEmergencia, Record<Lang, string>> = {
  voce_aqui: {
    pt: 'VOCÊ ESTÁ AQUI',
    en: 'YOU ARE HERE',
    es: 'USTED ESTÁ AQUÍ',
    de: 'SIE SIND HIER',
    fr: 'VOUS ÊTES ICI',
    it: 'VOI SIETE QUI',
    pl: 'TU JESTEŚ TUTAJ',
  },
  ponto_encontro: {
    pt: 'PONTO DE ENCONTRO',
    en: 'ASSEMBLY POINT',
    es: 'PUNTO DE ENCUENTRO',
    de: 'SAMMELPLATZ',
    fr: 'POINT DE RASSEMBLEMENT',
    it: 'PUNTO DI RACCOLTA',
    pl: 'MIEJSCE ZBIÓRKI',
  },
};

function dentro(face: ReturnType<typeof facePlaca>): boolean {
  return face.formas.every((f) =>
    [f.pontos, ...(f.furos ?? [])].every((anel) =>
      anel.every(([x, y]) => x >= -1e-6 && x <= face.largura + 1e-6 && y >= -1e-6 && y <= face.altura + 1e-6),
    ),
  );
}

const caixa = (formas: FormaFace[]) => {
  const c = caixaDasFormas(formas);
  if (!c) throw new Error('formas vazias');
  return c;
};

describe('face das placas do plano de emergência', () => {
  beforeEach(() => limparCacheFacePlaca());

  it('você está aqui: quadro claro com moldura, título nos 7 idiomas, planta genérica e marcador', () => {
    expect([...CONTEUDOS_FACE_EMERGENCIA].sort()).toEqual(['ponto_encontro', 'voce_aqui']);
    for (const lang of LANGS as readonly Lang[]) {
      expect(textoPadraoPlaca('voce_aqui', lang)).toBe(TEXTOS.voce_aqui[lang]);
      const partes = facePlacaPartes({
        conteudo: 'voce_aqui',
        modo: 'figura_texto',
        lang,
        largura: 600,
        altura: 450,
        tecnologia: 'fotoluminescente',
      });
      expect(partes.face.corFundo).toBe(CORES_PLACA.branco);
      expect(partes.face.formas.length).toBeGreaterThan(10);
      expect(partes.texto.length).toBeGreaterThan(0);
      expect(partes.linhasTexto?.join(' ')).toBe(TEXTOS.voce_aqui[lang]);
      // Moldura (forma com furo), planta em preto e marcador em vermelho.
      expect(partes.moldura.some((f) => (f.furos?.length ?? 0) > 0 && f.cor === CORES_PLACA.verde)).toBe(true);
      expect(partes.figura.some((f) => f.cor === CORES_PLACA.preto)).toBe(true);
      expect(partes.figura.some((f) => f.cor === CORES_PLACA.vermelho)).toBe(true);
      // Título claro sobre a faixa verde.
      expect(partes.texto.every((f) => f.cor === CORES_PLACA.branco)).toBe(true);
      // A planta fica abaixo do título, sem invadir a faixa do texto.
      const cp = caixa(partes.figura.filter((f) => f.cor !== CORES_PLACA.verde));
      expect(cp.x0).toBeGreaterThan(0);
      expect(cp.y1).toBeLessThanOrEqual((partes.caixaTexto?.y0 ?? 0) + 1e-6);
      expect(dentro(partes.face)).toBe(true);
    }
  });

  it('ponto de encontro: placa verde com pictograma de pessoas reunidas e o texto nos 7 idiomas', () => {
    for (const lang of LANGS as readonly Lang[]) {
      expect(textoPadraoPlaca('ponto_encontro', lang)).toBe(TEXTOS.ponto_encontro[lang]);
      const partes = facePlacaPartes({
        conteudo: 'ponto_encontro',
        modo: 'figura_texto',
        lang,
        largura: 600,
        altura: 600,
        tecnologia: 'fotoluminescente',
      });
      expect(partes.face.corFundo).toBe(CORES_PLACA.verde);
      expect(partes.figura.length).toBeGreaterThanOrEqual(6);
      expect(partes.figura.every((f) => f.cor === CORES_PLACA.claroFotoluminescente)).toBe(true);
      expect(partes.texto.length).toBeGreaterThan(0);
      expect(partes.linhasTexto?.join(' ')).toBe(TEXTOS.ponto_encontro[lang]);
      expect(partes.texto.every((f) => f.cor === CORES_PLACA.claroFotoluminescente)).toBe(true);
      const cf = caixa(partes.figura);
      const ct = caixa(partes.texto);
      expect(cf.y0).toBeGreaterThanOrEqual(ct.y1 - 1e-6);
      expect(dentro(partes.face)).toBe(true);
      // Três cabeças no pictograma (pessoas reunidas).
      expect(partes.figura.filter((f) => f.cor === CORES_PLACA.claroFotoluminescente).length).toBeGreaterThanOrEqual(6);
    }
  });

  it('todo caractere dos títulos tem glifo e os modos figura e texto continuam válidos', () => {
    const erros: string[] = [];
    for (const conteudo of CONTEUDOS_FACE_EMERGENCIA) {
      for (const lang of LANGS as readonly Lang[]) {
        for (const letra of textoPadraoPlaca(conteudo, lang)) {
          if (letra !== ' ' && !temGlifoPlaca(letra)) erros.push(`${conteudo}/${lang}: ${letra}`);
        }
        for (const modo of ['figura', 'texto', 'figura_texto'] as const) {
          const face = facePlaca({ conteudo, modo, lang, largura: 600, altura: 450, tecnologia: 'fotoluminescente' });
          if (face.formas.length === 0) erros.push(`${conteudo}/${lang}/${modo}: sem formas`);
          if (!dentro(face)) erros.push(`${conteudo}/${lang}/${modo}: forma fora da placa`);
        }
      }
    }
    expect(erros).toEqual([]);
  });

  it('faceParaSvg desenha o quadro claro e as formas', () => {
    const face = facePlaca({ conteudo: 'voce_aqui', modo: 'figura_texto', lang: 'pt', largura: 600, altura: 450, tecnologia: 'fotoluminescente' });
    const svg = faceParaSvg(face);
    expect(svg).toContain(`fill="${CORES_PLACA.branco}"`);
    expect(svg.split('<path ').length - 1).toBe(face.formas.length);
  });

  it('200 pedidos com os mesmos parâmetros calculam a face uma vez', () => {
    const base = { conteudo: 'voce_aqui' as const, modo: 'figura_texto' as const, lang: 'pt' as const, largura: 600, altura: 450, tecnologia: 'fotoluminescente' as const };
    const primeira = facePlaca(base);
    for (let i = 0; i < 199; i++) expect(facePlaca({ ...base })).toBe(primeira);
    expect(facePlacaCacheStats().calculos).toBe(1);
    facePlaca({ ...base, conteudo: 'ponto_encontro', altura: 600 });
    expect(facePlacaCacheStats().calculos).toBe(2);
    facePlaca({ ...base, lang: 'en' });
    expect(facePlacaCacheStats().calculos).toBe(3);
  });
});

describe('marcadores do plano de emergência: planta, legenda e quantitativo como as placas', () => {
  function cena(): Project {
    const p = createEmptyProject('emergencia');
    const ids = ['fam_inc_voce_aqui', 'fam_inc_ponto_encontro'];
    p.componentFamilies = Object.fromEntries(ids.map((id) => [id, structuredClone(familiaDaBiblioteca(id)!)]));
    ids.forEach((familyId, i) => {
      const id = `c${i}`;
      p.elements[id] = { id, kind: 'component', familyId, typeId: 'padrao', levelId: 'lv_0', order: i, x: 1 + i * 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: id };
    });
    return p;
  }

  it('placa deitada legível, com número próprio, sem contar duas vezes no quantitativo', () => {
    const p = cena();
    const itens = itensLegendaPreventivo(p, { levelId: 'lv_0' });
    expect(itens.map((i) => [i.numero, i.familiaId, i.quantidade])).toEqual([[1, 'fam_inc_voce_aqui', 1], [2, 'fam_inc_ponto_encontro', 1]]);
    expect(itens[0]!.rotulo).toBe('VOCÊ ESTÁ AQUI · Fotoluminescente · Simples · 600 × 450 mm');
    expect(itens[1]!.rotulo).toBe('PONTO DE ENCONTRO · Fotoluminescente · Simples · 600 × 850 mm');
    expect(linhasQuantitativoPreventivo(p, 'pt')).toHaveLength(2);
    for (const c of Object.values(p.elements) as Component[]) {
      const d = desenharPlacaPlanta(c, dadosPlacaDoComponente(p, c)!, { escala: 100, numero: 1 });
      expect(d.fills.length).toBeGreaterThan(10);
      // 7,5 mm de papel no maior lado, a 1:100.
      expect(Math.max(d.larguraModelo, d.alturaModelo)).toBeCloseTo(0.75, 6);
    }
  });

  it('você está aqui encosta na parede; a placa do ponto de encontro fica na frente do poste', () => {
    const p = cena();
    const [voce, encontro] = Object.values(p.elements) as Component[];
    const ys = (c: Component): number[] => desenharPlacaPlanta(c, dadosPlacaDoComponente(p, c)!, { escala: 100, numero: 1 }).caixa.map(([, y]) => y - c.y);
    expect(Math.max(...ys(voce!))).toBeCloseTo(0, 6);
    expect(Math.max(...ys(encontro!))).toBeCloseTo(0.25, 6);
    // Projeto antigo (família sem a frente da placa): a placa fica no eixo do poste.
    const antiga = p.componentFamilies!.fam_inc_ponto_encontro!;
    antiga.parametros = antiga.parametros.filter((x) => x.id !== 'yPlaca' && x.id !== 'modo');
    const velho = { ...encontro! };
    p.componentFamilies = { ...p.componentFamilies };
    p.elements[velho.id] = velho;
    expect(Math.max(...ys(velho))).toBeCloseTo(0.29, 6);
    expect(dadosPlacaDoComponente(p, velho)!.modo).toBe('figura_texto');
  });

  it('200 peças iguais calculam a face da planta uma vez por combinação', () => {
    const p = cena();
    for (let i = 0; i < 200; i++) {
      const id = `v${i}`;
      p.elements[id] = { id, kind: 'component', familyId: 'fam_inc_voce_aqui', typeId: 'padrao', levelId: 'lv_0', order: 10 + i, x: i, y: 1, z: 0, rotation: 0, mirrored: false, mark: id };
    }
    limparCacheFacePlaca();
    for (const c of Object.values(p.elements) as Component[]) desenharPlacaPlanta(c, dadosPlacaDoComponente(p, c)!, { escala: 100, numero: 1 });
    expect(facePlacaCacheStats().calculos).toBe(2);
  });
});
