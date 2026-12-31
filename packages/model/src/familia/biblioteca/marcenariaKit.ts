import type { PapelPeca, Peca } from '../tipos.ts';
import { FITA_PVC } from './geralApoio.ts';

/*
 * Peças de marcenaria montadas como na oficina, usadas pelos guarda-roupas, closets, racks, painéis e gabinetes: chapas com a
 * fita na borda certa, gaveta completa com corrediça, cabideiro de tubo oblongo com suporte, puxador em alça e pé nivelador.
 * Só dados (fórmulas em mm); quem calcula é o motor.
 *
 * Fita: `n`, `s`, `l` e `o` são as bordas do plano da chapa (norte = maior v). A borda da FRENTE do móvel é `o` na lateral
 * (u = profundidade) e `s` na chapa deitada (v = profundidade). Ferragem de metal vai no grupo `ferragens`, fora da lista de corte.
 *
 * Medidas de catálogo: corrediça telescópica 46 × 12,7 mm (Hettich KA 4532); tubo de cabideiro 30 × 15 mm (Salice Excessories).
 * O resto é prática de marcenaria, PROPOSTA do Hestia, a validar com o marceneiro.
 */

type N = string | number;
type Extra = Partial<Peca>;

/** Grupo das ferragens: aparecem no 3D, mas não entram na lista de corte (mesmo id do motor). */
export const FERRAGENS = 'ferragens';
export const METAL = 'mat_metal';
/** Fita na borda da frente: `FRENTE_X` para lateral e divisória, `FRENTE_Z` para base, topo e prateleira. */
export const FRENTE_X: Peca['fita'] = { o: FITA_PVC };
export const FRENTE_Z: Peca['fita'] = { s: FITA_PVC };
export const TOPO: Peca['fita'] = { n: FITA_PVC };
export const QUATRO_BORDAS: Peca['fita'] = { n: FITA_PVC, s: FITA_PVC, l: FITA_PVC, o: FITA_PVC };

const s = (v: N): string => String(v);
/** Fórmula entre parênteses quando não é um nome ou número simples. */
export const par = (v: N): string => (/^[\w.]+$/.test(s(v)) ? s(v) : `(${s(v)})`);

/** Chapa em pé de lado (lateral, divisória): `prof` × `alt`, espessura do corpo, fita na frente. */
export function lateral(id: string, nome: string, x: N, y: N, z: N, prof: N, alt: N, extra: Extra = {}): Peca {
  return { id, nome, papel: 'lateral', eixo: 'x', origem: [s(x), s(y), s(z)], tamanho: [s(prof), s(alt)], espessura: 'esp', material: 'corpo', fita: FRENTE_X, veio: 'b', ...extra };
}

/** Chapa deitada (base, topo, prateleira): `larg` × `prof`, espessura do corpo, fita na frente. */
export function deitada(id: string, nome: string, papel: PapelPeca, x: N, y: N, z: N, larg: N, prof: N, extra: Extra = {}): Peca {
  return { id, nome, papel, eixo: 'z', origem: [s(x), s(y), s(z)], tamanho: [s(larg), s(prof)], espessura: 'esp', material: 'corpo', fita: FRENTE_Z, veio: 'a', ...extra };
}

/** Chapa de pé de frente (rodapé, travessa, reforço): `larg` × `alt`, espessura do corpo. */
export function emPe(id: string, nome: string, papel: PapelPeca, x: N, y: N, z: N, larg: N, alt: N, extra: Extra = {}): Peca {
  return { id, nome, papel, eixo: 'y', origem: [s(x), s(y), s(z)], tamanho: [s(larg), s(alt)], espessura: 'esp', material: 'corpo', veio: 'a', ...extra };
}

/** Fundo de MDF de 6 mm, já na chapa de corte `mdf6`. */
export function fundo6(id: string, nome: string, x: N, y: N, z: N, larg: N, alt: N, extra: Extra = {}): Peca {
  return { id, nome, papel: 'fundo', eixo: 'y', origem: [s(x), s(y), s(z)], tamanho: [s(larg), s(alt)], espessura: '6', material: 'mat_fundo', chapa: 'mdf6', veio: 'livre', ...extra };
}

/** Porta ou frente de gaveta de 18 mm com as quatro bordas fitadas; `y` é a face de FORA (a chapa vai até `y + 18`). */
export function frente(id: string, nome: string, papel: 'porta' | 'frente_gaveta', x: N, y: N, z: N, larg: N, alt: N, extra: Extra = {}): Peca {
  return {
    id, nome, papel, eixo: 'y', origem: [s(x), s(y), s(z)], tamanho: [s(larg), s(alt)], espessura: '18', material: 'mat_porta', chapa: 'mdf18',
    fita: QUATRO_BORDAS, veio: papel === 'porta' ? 'b' : 'a', ...extra,
  };
}

/**
 * Frente de gaveta com recorte de pega no meio da borda de cima (dispensa puxador): `pega` × `fundura`, cantos arredondados.
 * A borda do recorte também leva fita; na lista de corte a chapa sai com o contorno.
 */
export function frenteComRecorte(id: string, nome: string, x: N, y: N, z: N, larg: N, alt: N, pega: N = 'min(140, L / 3)', fundura: N = 28, extra: Extra = {}): Peca {
  const w = s(larg); const h = s(alt);
  const a = `(${par(w)} - ${par(pega)}) / 2`; const b = `(${par(w)} + ${par(pega)}) / 2`; const f = `${par(h)} - ${par(fundura)}`;
  // Canto de dentro com raio de 14 mm em quatro trechos (o motor só arredonda canto convexo).
  const arco = [[14, 0], [8.642, 1.066], [4.101, 4.101], [1.066, 8.642], [0, 14]] as const;
  const dentroB = [...arco].reverse().map(([u, v]): [string, string] => [`${b} - ${u}`, `${f} + ${v}`]);
  const dentroA = arco.map(([u, v]): [string, string] => [`${a} + ${u}`, `${f} + ${v}`]);
  return frente(id, nome, 'frente_gaveta', x, y, z, larg, alt, {
    contorno: { tipo: 'poligono', pontos: [['0', '0'], [w, '0'], [w, h], [b, h], ...dentroB, ...dentroA, [a, h], ['0', h]], raios: ['0', '0', '0', '5', ...Array<string>(10).fill('0'), '5', '0'] }, ...extra,
  });
}

/**
 * Puxador em alça: barra chata dobrada, com as duas pontas presas na frente. Ocupa a mesma caixa do puxador antigo:
 * `comp` no sentido escolhido, `secao` na outra medida da frente e `saliencia` para fora da face `yFace`.
 */
export function puxadorAlca(
  id: string, nome: string, sentido: 'horizontal' | 'vertical', x: N, yFace: N, z: N, comp: N, secao: N, saliencia: N, extra: Extra = {},
): Peca {
  const c = s(comp);
  const p = s(saliencia);
  const t = `min(6, ${par(p)} / 3)`;
  // Contorno em C aberto para a frente: `ao longo` da barra × `d` (0 = ponta de fora, saliência = face da frente).
  const pontos: Array<[string, string]> = [
    ['0', p], ['0', '0'], [c, '0'], [c, p], [`${par(c)} - ${t}`, p], [`${par(c)} - ${t}`, t], [t, t], [t, p],
  ];
  const raios = ['0', `${t} + 2`, `${t} + 2`, '0', '0', '0', '0', '0'];
  const h = sentido === 'horizontal';
  return {
    id, nome, papel: 'generica', eixo: h ? 'z' : 'x', origem: [s(x), `${par(yFace)} - ${par(p)}`, s(z)], tamanho: h ? [c, p] : [p, c], espessura: s(secao),
    contorno: { tipo: 'poligono', pontos: h ? pontos : pontos.map(([u, v]) => [v, u]), raios }, material: METAL, veio: 'livre', grupo: FERRAGENS, ...extra,
  };
}

/** Cabideiro: tubo oblongo de 30 × 15 mm com um suporte de cada lado. `x` e `vao` são a face e a luz entre as chapas; `yEixo` e `zEixo`, o eixo do tubo. */
export function cabideiro(id: string, nome: string, x: N, yEixo: N, zEixo: N, vao: N, extra: Extra = {}): Peca[] {
  const base = { papel: 'generica' as const, eixo: 'x' as const, material: METAL, veio: 'livre' as const, grupo: FERRAGENS };
  const y = (m: number): string => `${par(yEixo)} - ${m / 2}`;
  const z = (m: number): string => `${par(zEixo)} - ${m / 2}`;
  const suporte = (lado: string, rotulo: string, px: string): Peca => ({
    id: `${id}${lado}`, nome: `${nome}: suporte ${rotulo}`, ...base, origem: [px, y(26), z(44)], tamanho: ['26', '44'], espessura: '5', contorno: { tipo: 'retangulo', raioCanto: '12' }, ...extra,
  });
  return [
    { id, nome, ...base, origem: [`${par(x)} + 5`, y(15), z(30)], tamanho: ['15', '30'], espessura: `${par(vao)} - 10`, contorno: { tipo: 'retangulo', raioCanto: '7.4' }, ...extra },
    suporte('SupE', 'esquerdo', s(x)),
    suporte('SupD', 'direito', `${par(x)} + ${par(vao)} - 5`),
  ];
}

/** Pé nivelador redondo sob a base, escondido atrás do rodapé (`cx`, `cy` = centro). */
export function peNivelador(id: string, nome: string, cx: N, cy: N, altura: N, extra: Extra = {}): Peca {
  return {
    id, nome, papel: 'generica', eixo: 'z', origem: [`${par(cx)} - 15`, `${par(cy)} - 15`, '0'], tamanho: ['30', '30'], espessura: s(altura),
    contorno: { tipo: 'retangulo', raioCanto: '14.9' }, material: METAL, veio: 'livre', grupo: FERRAGENS, ...extra,
  };
}

export interface CaixaDeGaveta {
  /** Prefixo dos ids das peças. */
  id: string;
  nome: string;
  /** Face da chapa esquerda e luz do vão onde a gaveta corre. */
  x: N;
  vao: N;
  /** Face de trás da frente da gaveta (início da caixa) e profundidade da caixa. */
  y: N;
  prof: N;
  /** Cota de baixo e altura da caixa (sem a frente); a altura precisa passar de 52 mm para caber a corrediça. */
  z: N;
  alt: N;
  /** Recorte em U aberto para trás, por onde passa o sifão: começa em `x` (absoluto), tem `larg` de luz e vai de `y` até o fundo da caixa. */
  recorte?: { x: N; larg: N; y: N };
}

/**
 * Caixa de gaveta sem a frente: duas laterais, contrafrente e traseira de 15 mm entre elas, fundo de 6 mm parafusado por baixo e
 * o par de corrediças de 12,7 mm nos 13 mm de folga de cada lado. A frente (`frente`) é parafusada na contrafrente.
 */
export function caixaDeGaveta(g: CaixaDeGaveta, extra: Extra = {}): Peca[] {
  const x0 = `${par(g.x)} + 13`;
  const w = `${par(g.vao)} - 26`;
  const li = `${par(g.vao)} - 56`;
  const zc = `${par(g.z)} + 6`;
  const hc = `${par(g.alt)} - 6`;
  const yf = `${par(g.y)} + ${par(g.prof)}`;
  const chapa15 = { espessura: '15', chapa: 'mdf15', fita: TOPO, veio: 'a' as const, ...extra };
  const L = (k: string, nome: string, x: string, y: N, prof: N): Peca => lateral(`${g.id}${k}`, `${g.nome}: ${nome}`, x, y, zc, prof, hc, chapa15);
  const F = (k: string, nome: string, x: string, y: string, larg: string): Peca => emPe(`${g.id}${k}`, `${g.nome}: ${nome}`, 'painel', x, y, zc, larg, hc, chapa15);
  const r = g.recorte;
  const corredica = (k: string, x: string): Peca => ({
    id: `${g.id}${k}`, nome: `${g.nome}: corrediça`, papel: 'generica', eixo: 'x', origem: [x, s(g.y), `${zc} + (${hc}) / 2 - 23`], tamanho: [s(g.prof), '46'], espessura: '12.7',
    material: METAL, veio: 'livre', grupo: FERRAGENS, ...extra,
  });
  const fundo: Peca = {
    id: `${g.id}Fundo`, nome: `${g.nome}: fundo`, papel: 'fundo', eixo: 'z', origem: [x0, s(g.y), s(g.z)], tamanho: [w, s(g.prof)], espessura: '6', material: 'mat_fundo', chapa: 'mdf6', veio: 'livre',
    ...(r === undefined ? {} : {
      contorno: {
        tipo: 'poligono' as const,
        pontos: ((a: string, b: string, c: string): Array<[string, string]> => [
          ['0', '0'], [w, '0'], [w, s(g.prof)], [b, s(g.prof)], [b, c], [a, c], [a, s(g.prof)], ['0', s(g.prof)],
        ])(`${par(r.x)} - (${x0})`, `${par(r.x)} + ${par(r.larg)} - (${x0})`, `${par(r.y)} - ${par(g.y)}`),
      },
    }),
    ...extra,
  };
  const traseira = r === undefined
    ? [F('Tras', 'traseira', `${x0} + 15`, `${yf} - 15`, li)]
    : [
        F('TrasE', 'traseira esquerda', `${x0} + 15`, `${yf} - 15`, `${par(r.x)} - 15 - (${x0} + 15)`),
        F('TrasD', 'traseira direita', `${par(r.x)} + ${par(r.larg)} + 15`, `${yf} - 15`, `${x0} + ${w} - 15 - (${par(r.x)} + ${par(r.larg)} + 15)`),
        L('RecE', 'lateral do recorte do sifão, esquerda', `${par(r.x)} - 15`, r.y, `${yf} - ${par(r.y)}`),
        L('RecD', 'lateral do recorte do sifão, direita', `${par(r.x)} + ${par(r.larg)}`, r.y, `${yf} - ${par(r.y)}`),
        F('RecF', 'frente do recorte do sifão', `${par(r.x)} - 15`, `${par(r.y)} - 15`, `${par(r.larg)} + 30`),
      ];
  return [
    L('LatE', 'lateral esquerda', x0, g.y, g.prof),
    L('LatD', 'lateral direita', `${x0} + ${w} - 15`, g.y, g.prof),
    F('Contra', 'contrafrente', `${x0} + 15`, s(g.y), li),
    ...traseira,
    fundo,
    corredica('CorE', s(g.x)),
    corredica('CorD', `${par(g.x)} + ${par(g.vao)} - 12.7`),
  ];
}
