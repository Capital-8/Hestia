import type { Corpo, FormaCorpo, PapelCorpo, Perfil, Ponto2, Ponto3 } from '../tiposCorpo.ts';
import type { Ligacao } from '../tiposLigacao.ts';
import type { Primitivo2D, Simbolo2D } from '../tiposRepresentacao.ts';
import { ligacaoEletrica } from './eletricaApoio.ts';
import {
  MATERIAL_LAMPADA_BASE,
  MATERIAL_LAMPADA_CAP,
  MATERIAIS_LAMPADA_ACESA,
} from './lampadasMateriais.ts';

/*
 * Geometria paramétrica das lâmpadas avulsas (ficha elet-lampada). Origem no centro da base, eixo da lâmpada em +Z:
 * o contato elétrico fica em z = 0 e o corpo cresce até A. Medidas em mm; valores típicos de mercado (conferir).
 * Um só arquivo de formas para a lâmpada avulsa e para as luminárias (a ligação das luminárias com estas formas entra em
 * segunda etapa, depois de integrar a aparência das luminárias; ver relatório e docs/familias-parametricas/lampadas.md).
 */

export const TEMPERATURAS_COR = [2700, 3000, 4000, 6500] as const;
export type TemperaturaCor = (typeof TEMPERATURAS_COR)[number];

/** Valores dos formatos (tipo da família) que escolhem a forma da lâmpada. */
export type FormatoLampada =
  | 'a60_led'
  | 'a60_filamento'
  | 'vela_e14'
  | 'globo_g95_e27'
  | 'par20_e27'
  | 'par30_e27'
  | 'par38_e27'
  | 'mr16_gu53'
  | 'gu10'
  | 'dicroica'
  | 't8'
  | 'circular'
  | 'compacta_espiral_e27'
  | 'mini_bulbo'
  | 'fita_led_12v';

const MEDIO_FINO: ('medio' | 'fino')[] = ['medio', 'fino'];
const fator = (v: number): string => String(Math.round(v * 10000) / 10000);
const entreHB = (t: number): string => (t === 0 ? 'HB' : t === 1 ? 'A' : `HB + (A - HB) * ${fator(t)}`);
const qf = (v: FormatoLampada): string => `formato == "${v}"`;
const qfs = (...vs: FormatoLampada[]): string => vs.map(qf).join(' || ');

function corpo(id: string, nome: string, papel: PapelCorpo, forma: FormaCorpo, origem: Ponto3, material: string | undefined, extra: Partial<Corpo> = {}): Corpo {
  return { id, nome, papel, forma, quadro: { origem }, ...(material === undefined ? {} : { material }), ...extra };
}

function circulo(diametro: string, segmentos = '16'): Perfil {
  return { tipo: 'circulo', diametro, segmentos };
}

function perfilBaseRosca(): Perfil {
  const filetes = 4;
  const pontos: Ponto2[] = [['0', '0'], ['DB / 2', '0']];
  for (let k = 0; k < filetes; k++) {
    const v1 = `HB * ${fator((k + 0.25) / filetes)}`;
    const v2 = `HB * ${fator((k + 0.75) / filetes)}`;
    const r1 = k % 2 === 0 ? 'DB / 2' : '(DB / 2) - 2';
    const r2 = k % 2 === 0 ? '(DB / 2) - 2' : 'DB / 2';
    pontos.push([r1, v1], [r2, v2]);
  }
  pontos.push(['DB / 2', 'HB'], ['0', 'HB']);
  return { tipo: 'poligono', pontos };
}

/** Bulbo em pera (A60 e mini bulbo): Ø L, comprimento total A, pescoço junto à base. */
function perfilPera(): Perfil {
  return {
    tipo: 'poligono',
    pontos: [
      ['0', 'HB'],
      ['DB / 2', 'HB'],
      ['L * 0.22', entreHB(0.12)],
      ['L * 0.22', entreHB(0.25)],
      ['L * 0.39', entreHB(0.38)],
      ['L * 0.49', entreHB(0.52)],
      ['L / 2', entreHB(0.68)],
      ['L / 2', entreHB(0.84)],
      ['L * 0.47', entreHB(0.94)],
      ['L * 0.35', 'A'],
      ['0', 'A'],
    ],
  };
}

/** Vela E14: Ø L na metade inferior e ponta afilada no topo. */
function perfilVela(): Perfil {
  return {
    tipo: 'poligono',
    pontos: [
      ['0', 'HB'],
      ['DB / 2', 'HB'],
      ['L * 0.28', entreHB(0.08)],
      ['L * 0.45', entreHB(0.18)],
      ['L / 2', entreHB(0.3)],
      ['L / 2', entreHB(0.64)],
      ['L * 0.42', entreHB(0.82)],
      ['L * 0.24', entreHB(0.94)],
      ['0', 'A'],
    ],
  };
}

/** Globo G95: esfera achatada Ø L sobre o pescoço da base. */
function perfilGlobo(): Perfil {
  return {
    tipo: 'poligono',
    pontos: [
      ['0', 'HB'],
      ['DB / 2', 'HB'],
      ['L * 0.26', entreHB(0.1)],
      ['L * 0.42', entreHB(0.22)],
      ['L / 2', entreHB(0.4)],
      ['L / 2', entreHB(0.62)],
      ['L * 0.42', entreHB(0.8)],
      ['L * 0.26', entreHB(0.93)],
      ['0', 'A'],
    ],
  };
}

/** Corpo 4 variantes emissivas (2700/3000/4000/6500 K), uma ativa por vez pelo parâmetro temperaturaCor. */
function corposEmissivos(prefixo: string, nome: string, quando: string, forma: FormaCorpo, origem: Ponto3): Corpo[] {
  return TEMPERATURAS_COR.map((k) =>
    corpo(`${prefixo}_${k}`, `${nome} ${k} K`, 'visor', forma, origem, MATERIAIS_LAMPADA_ACESA[k], {
      quando: `(${quando}) && temperaturaCor == ${k}`,
      detalhe3d: MEDIO_FINO,
    }),
  );
}

function corposBaseRosca(quando: string): Corpo[] {
  return [
    corpo('base_rosca', 'Base roscada', 'generico', { tipo: 'revolucao', perfil: perfilBaseRosca(), angulo: '360', segmentos: '16' }, ['0', '0', '0'], MATERIAL_LAMPADA_BASE, {
      quando,
      detalhe3d: MEDIO_FINO,
    }),
  ];
}

/**
 * Corpos paramétricos de todos os formatos da família `Lâmpada`: 99 definições condicionadas por `formato`; cada tipo
 * resolve só os seus 2 a 8 corpos ativos. O vidro usa o parâmetro `corVidro` (id de material da biblioteca única) e as
 * partes luminosas trocam de material com `temperaturaCor` (materiais emissivos da biblioteca).
 */
export function corposLampadaAvulsa(): Corpo[] {
  const out: Corpo[] = [];

  // 1. A60 LED e A60 filamento: mesmo bulbo em pera; o filamento é o anel emissivo interno.
  {
    const q = qfs('a60_led', 'a60_filamento');
    out.push(
      corpo('a60_bulbo', 'Bulbo A60 e pescoço', 'visor', { tipo: 'revolucao', perfil: perfilPera(), angulo: '360', segmentos: '16' }, ['0', '0', '0'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: 'a60_base', nome: 'Base roscada da lâmpada A60' })),
    );
    out.push(
      ...corposEmissivos(
        'a60_nucleo',
        'Núcleo emissivo da lâmpada A60',
        q,
        { tipo: 'revolucao', perfil: circulo('max(2, L * 0.1)', '10'), angulo: '360', segmentos: '12', afastamento: 'L * 0.12' },
        ['0', '0', entreHB(0.55)],
      ),
    );
  }

  // 2. Vela E14.
  {
    const q = qf('vela_e14');
    out.push(
      corpo('vela_bulbo', 'Bulbo vela', 'visor', { tipo: 'revolucao', perfil: perfilVela(), angulo: '360', segmentos: '16' }, ['0', '0', '0'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: 'vela_base', nome: 'Base roscada da vela' })),
      ...corposEmissivos(
        'vela_nucleo',
        'Núcleo emissivo da vela',
        q,
        { tipo: 'extrusao', perfil: circulo('max(2, L * 0.12)', '10'), comprimento: 'max(6, (A - HB) * 0.35)' },
        ['0', '0', entreHB(0.3)],
      ),
    );
  }

  // 3. Globo G95 E27.
  {
    const q = qf('globo_g95_e27');
    out.push(
      corpo('globo_bulbo', 'Globo G95', 'visor', { tipo: 'revolucao', perfil: perfilGlobo(), angulo: '360', segmentos: '16' }, ['0', '0', '0'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: 'globo_base', nome: 'Base roscada do globo' })),
      ...corposEmissivos(
        'globo_nucleo',
        'Núcleo emissivo do globo',
        q,
        { tipo: 'extrusao', perfil: circulo('max(2, L * 0.1)', '10'), comprimento: 'max(6, (A - HB) * 0.3)' },
        ['0', '0', entreHB(0.4)],
      ),
    );
  }

  // 4. Mini bulbo.
  {
    const q = qf('mini_bulbo');
    out.push(
      corpo('mini_bulbo', 'Mini bulbo', 'visor', { tipo: 'revolucao', perfil: perfilPera(), angulo: '360', segmentos: '16' }, ['0', '0', '0'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: 'mini_base', nome: 'Base roscada do mini bulbo' })),
      ...corposEmissivos(
        'mini_nucleo',
        'Núcleo emissivo do mini bulbo',
        q,
        { tipo: 'extrusao', perfil: circulo('max(2, L * 0.14)', '10'), comprimento: 'max(4, (A - HB) * 0.3)' },
        ['0', '0', entreHB(0.35)],
      ),
    );
  }

  // 5. Compacta espiral E27: três anéis (toro) e base roscada.
  {
    const q = qf('compacta_espiral_e27');
    for (const [k, zExpr] of [['1', entreHB(0.28)], ['2', entreHB(0.52)], ['3', 'A - 4']] as const) {
      out.push(
        corpo(`compacta_anel${k}`, `Espiral da compacta ${k}`, 'visor', { tipo: 'revolucao', perfil: circulo('8', '10'), angulo: '360', segmentos: '12', afastamento: 'L / 2 - 8' }, ['0', '0', zExpr], 'corVidro', {
          quando: q,
          detalhe3d: MEDIO_FINO,
        }),
      );
    }
    out.push(...corposBaseRosca(q).map((c) => ({ ...c, id: 'compacta_base', nome: 'Base roscada da compacta' })));
    out.push(
      ...corposEmissivos(
        'compacta_nucleo',
        'Núcleo emissivo da compacta',
        q,
        { tipo: 'extrusao', perfil: circulo('max(4, L * 0.2)', '12'), comprimento: 'max(4, (A - HB) * 0.25)' },
        ['0', '0', entreHB(0.36)],
      ),
    );
  }

  // 6. Circular: disco Ø L sobre a base, com lente emissiva na face superior.
  {
    const q = qf('circular');
    out.push(
      corpo('circular_corpo', 'Corpo circular', 'visor', { tipo: 'extrusao', perfil: circulo('L', '24'), comprimento: 'max(4, A - HB - 2)' }, ['0', '0', 'HB'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: 'circular_base', nome: 'Base roscada da circular' })),
      ...corposEmissivos(
        'circular_lente',
        'Lente emissiva da circular',
        q,
        { tipo: 'extrusao', perfil: circulo('max(4, L - 10)', '24'), comprimento: '2' },
        ['0', '0', 'A - 2'],
      ),
    );
  }

  // 7. Refletores PAR20/PAR30/PAR38 E27: corpo cônico, base roscada e lente emissiva.
  for (const [formato, prefixo, nome] of [
    ['par20_e27', 'par20', 'PAR20'],
    ['par30_e27', 'par30', 'PAR30'],
    ['par38_e27', 'par38', 'PAR38'],
  ] as const) {
    const q = qf(formato);
    out.push(
      corpo(`${prefixo}_corpo`, `Refletor ${nome}`, 'visor', { tipo: 'transicao', perfilA: circulo('max(4, L * 0.45)', '16'), perfilB: circulo('L', '16'), comprimento: 'max(4, A - HB - 2)' }, ['0', '0', 'HB'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposBaseRosca(q).map((c) => ({ ...c, id: `${prefixo}_base`, nome: `Base roscada do refletor ${nome}` })),
      ...corposEmissivos(
        `${prefixo}_lente`,
        `Lente emissiva ${nome}`,
        q,
        { tipo: 'extrusao', perfil: circulo('max(4, L - 4)', '16'), comprimento: '2' },
        ['0', '0', 'A - 2'],
      ),
    );
  }

  // 8. Spots com pinos: GU10 (2 pinos), MR16 GU5.3 (pinos finos) e dicroica.
  for (const [formato, prefixo, nome, pinoD, pinoE, pinoSpacing] of [
    ['gu10', 'gu10', 'GU10', '5', '8', '20'],
    ['mr16_gu53', 'mr16', 'MR16 GU5.3', '2', '8', '5'],
    ['dicroica', 'dicroica', 'Dicroica', '5', '8', '20'],
  ] as const) {
    const q = qf(formato);
    out.push(
      corpo(`${prefixo}_corpo`, `Corpo ${nome}`, 'visor', { tipo: 'transicao', perfilA: circulo('max(4, L - 12)', '16'), perfilB: circulo('L', '16'), comprimento: 'max(4, A - 10)' }, ['0', '0', '8'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposEmissivos(
        `${prefixo}_lente`,
        `Lente emissiva ${nome}`,
        q,
        { tipo: 'extrusao', perfil: circulo('max(4, L - 4)', '16'), comprimento: '2' },
        ['0', '0', 'A - 2'],
      ),
      corpo(`${prefixo}_pino1`, `Pino esquerdo ${nome}`, 'generico', { tipo: 'extrusao', perfil: circulo(pinoD, '10'), comprimento: pinoE }, [`-${Number(pinoSpacing) / 2}`, '0', '0'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo(`${prefixo}_pino2`, `Pino direito ${nome}`, 'generico', { tipo: 'extrusao', perfil: circulo(pinoD, '10'), comprimento: pinoE }, [String(Number(pinoSpacing) / 2), '0', '0'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
    );
  }

  // 9. Tubular T8 600/1200/1500: tubo, dois bocais, dois pinos por ponta e módulo emissivo.
  {
    const q = qf('t8');
    out.push(
      corpo('t8_tubo', 'Tubo T8', 'visor', { tipo: 'extrusao', perfil: circulo('L', '16'), comprimento: 'max(20, A - 44)' }, ['0', '0', '22'], 'corVidro', {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_bocal_inferior', 'Bocal inferior T8', 'generico', { tipo: 'extrusao', perfil: circulo('30', '16'), comprimento: '18' }, ['0', '0', '4'], MATERIAL_LAMPADA_CAP, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_bocal_superior', 'Bocal superior T8', 'generico', { tipo: 'extrusao', perfil: circulo('30', '16'), comprimento: '18' }, ['0', '0', 'A - 22'], MATERIAL_LAMPADA_CAP, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_pino_inf_1', 'Pino inferior esquerdo T8', 'generico', { tipo: 'extrusao', perfil: circulo('3', '10'), comprimento: '4' }, ['-6.5', '0', '0'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_pino_inf_2', 'Pino inferior direito T8', 'generico', { tipo: 'extrusao', perfil: circulo('3', '10'), comprimento: '4' }, ['6.5', '0', '0'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_pino_sup_1', 'Pino superior esquerdo T8', 'generico', { tipo: 'extrusao', perfil: circulo('3', '10'), comprimento: '4' }, ['-6.5', '0', 'A - 4'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      corpo('t8_pino_sup_2', 'Pino superior direito T8', 'generico', { tipo: 'extrusao', perfil: circulo('3', '10'), comprimento: '4' }, ['6.5', '0', 'A - 4'], MATERIAL_LAMPADA_BASE, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
    );
    out.push(
      ...corposEmissivos(
        't8_modulo',
        'Módulo emissivo T8',
        q,
        { tipo: 'extrusao', perfil: circulo('max(8, L * 0.45)', '12'), comprimento: 'max(20, A - 80)' },
        ['0', '0', '40'],
      ),
    );
  }

  // 10. Fita/módulo LED 12 V: trecho de 100 mm (L × P × A), placa e lente emissiva.
  {
    const q = qf('fita_led_12v');
    out.push(
      corpo('fita_placa', 'Placa do módulo 12 V', 'corpo', { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'L', altura: 'P', raioCanto: '1' }, comprimento: 'max(1, A - 1)' }, ['0', '0', '0'], MATERIAL_LAMPADA_CAP, {
        quando: q,
        detalhe3d: MEDIO_FINO,
      }),
      ...corposEmissivos(
        'fita_lente',
        'Lente emissiva do módulo 12 V',
        q,
        { tipo: 'extrusao', perfil: { tipo: 'retangulo', largura: 'max(4, L - 4)', altura: 'max(2, P - 2)', raioCanto: '0.5' }, comprimento: '1' },
        ['0', '0', 'A - 1'],
      ),
    );
  }

  return out;
}

/** Ligação única da lâmpada: o soquete na base (centro em z = 0, apontando para fora, eixo −Z). */
export function ligacaoSoquete(): Ligacao[] {
  return [
    ligacaoEletrica('soquete', 'Soquete (base)', 'eletrica_forca', ['0', '0', '0'], ['0', '0', '-1'], {
      sistema: 'Soquete',
      diametro: 'DB',
      fluxo: 'entrada',
      propriedades: { potencia: 'potencia' },
    }),
  ];
}

/** Símbolo 2D simples da lâmpada: círculo com oito raios, centrado na origem. */
export function simboloLampada(): Simbolo2D {
  const primitivos: Primitivo2D[] = [{ tipo: 'circulo', centro: ['0', '0'], raio: '30' }];
  for (let k = 0; k < 8; k++) {
    const a = (Math.PI / 4) * k;
    const c = Math.cos(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    const s = Math.sin(a).toFixed(4); // units-ok: expressão geométrica paramétrica
    primitivos.push({
      tipo: 'linha',
      de: [`42 * ${c}`, `42 * ${s}`],
      ate: [`62 * ${c}`, `62 * ${s}`],
    });
  }
  return {
    id: 'planta',
    nome: 'Planta da lâmpada',
    vistas: ['planta'],
    plano: 'xy',
    substituiGeometria: true,
    primitivos,
  };
}
