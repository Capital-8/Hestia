import type { ReactElement } from 'react';
import { ICONES_MASSA_TERRENO } from './iconesMassaTerreno.ts';
import { ICONES_MEP } from './iconesMep.ts';

/**
 * Ícones de ferramenta no estilo da faixa do Revit: sólidos cinza sombreados em 3D (luz de cima-esquerda),
 * azul para superfícies (piso, forro, ambiente) e laranja para a ação (setas, esboço).
 * Geometria em 32×32; as cores vêm das classes `ic-*` em styles.css e dos degradês de `IconDefs`.
 */
const p = (c: string, d: string, x = ''): string => `<path class="ic-${c}" d="${d}"${x ? ` ${x}` : ''}/>`;

// Esfera (Materiais, no menu Gerenciar): xadrez 6×6 de azul-escuro e azul-claro sobre o disco, em projeção ortográfica inclinada (linhas são arcos de elipse). Sombreado por degradês radiais de IconDefs.
const ESFERA_XADREZ = 'M16 29L16 29L16 28.9L15.2 28.9L14.3 28.8L13.5 28.7L12.8 28.5L13.3 28.7ZM20.6 28.1L20.6 28.2L20 28.4L19.2 28.5L18.7 28.7ZM11.4 28.1L11.4 28.2L12 28.4L12.8 28.5L12 28.1L11.4 27.5L10.8 26.7L10.4 25.7L9.1 25.4L8 25L7.1 24.6L6.2 24.1L7.1 25.3L8 26.2L8.9 26.9ZM16 28.9L16.8 28.9L17.7 28.8L18.5 28.7L19.2 28.5L20 28.1L20.6 27.5L21.2 26.7L21.6 25.7L20.3 25.9L18.9 26.1L17.5 26.2L16 26.2L16 27.2L16 28L16 28.5ZM26.9 23L26.9 23.1L26.4 23.6L25.8 24.1L24.9 25.3L24 26.2L23.1 26.9ZM5.1 23L5.1 23.1L5.6 23.6L6.2 24.1L5.6 22.9L5.1 21.5L4.8 20L4.7 18.4L4 17.9L3.4 17.3L3.1 16.6L3 16L3 16ZM10.4 25.7L11.7 25.9L13.1 26.1L14.5 26.2L16 26.2L16 25.1L16 23.8L16 22.4L16 20.9L14.3 20.8L12.6 20.7L11 20.5L9.5 20.2L9.6 21.8L9.7 23.2L10 24.5ZM21.6 25.7L22.9 25.4L24 25L24.9 24.6L25.8 24.1L26.4 22.9L26.9 21.5L27.2 20L27.3 18.4L26.3 19L25.2 19.4L23.9 19.9L22.5 20.2L22.4 21.8L22.3 23.2L22 24.5ZM29 16L29 16L29 16ZM3 16L3 16L3.1 14.4L3.4 12.9L4 11.4L4.7 10L4.8 9.4L5.1 9ZM4.7 18.4L5.7 19L6.8 19.4L8.1 19.9L9.5 20.2L9.6 18.6L9.7 17L10 15.3L10.4 13.6L9.1 13.3L8 13L7.1 12.5L6.2 12.1L5.6 13.6L5.1 15.2L4.8 16.8ZM16 20.9L17.7 20.8L19.4 20.7L21 20.5L22.5 20.2L22.4 18.6L22.3 17L22 15.3L21.6 13.6L20.3 13.9L18.9 14L17.5 14.2L16 14.2L16 15.9L16 17.6L16 19.3ZM27.3 18.4L28 17.9L28.6 17.3L28.9 16.6L29 16L28.9 14.4L28.6 12.9L28 11.4L27.3 10L27.2 10.5L26.9 11.1L26.4 11.6L25.8 12.1L26.4 13.6L26.9 15.2L27.2 16.8ZM8.9 5.1L9.1 5L10.4 4.3L10.8 4.1L11.4 3.9ZM4.7 10L4.8 10.5L5.1 11.1L5.6 11.6L6.2 12.1L7.1 10.6L8 9.2L9.1 7.9L10.4 6.8L10 6.5L9.7 6.2L9.6 5.9L9.5 5.6L8.1 6.4L6.8 7.5L5.7 8.7ZM10.4 13.6L11.7 13.9L13.1 14L14.5 14.2L16 14.2L16 12.5L16 10.9L16 9.4L16 8L15.2 8L14.3 7.9L13.5 7.8L12.8 7.7L12 9L11.4 10.5L10.8 12ZM21.6 13.6L22.9 13.3L24 13L24.9 12.5L25.8 12.1L24.9 10.6L24 9.2L22.9 7.9L21.6 6.8L21.2 7L20.6 7.3L20 7.5L19.2 7.7L20 9L20.6 10.5L21.2 12ZM27.3 10L27.2 9.4L26.9 9L23.1 5.1L22.9 5L21.6 4.3L22 4.6L22.3 4.9L22.4 5.2L22.5 5.6L23.9 6.4L25.2 7.5L26.3 8.7ZM13.3 3.3L13.5 3.3L14.3 3.3L15.2 3.5L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L16 3.4L16 3.1L16 3ZM10.4 4.3L10 4.6L9.7 4.9L9.6 5.2L9.5 5.6L11 4.9L12.6 4.4L14.3 4L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L14.5 3.7L13.1 3.7L11.7 3.9ZM10.4 6.8L10.8 7L11.4 7.3L12 7.5L12.8 7.7L13.5 6.5L14.3 5.4L15.2 4.6L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L14.5 4.4L13.1 5L11.7 5.8ZM16 8L16.8 8L17.7 7.9L18.5 7.8L19.2 7.7L18.5 6.5L17.7 5.4L16.8 4.6L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L16 4.7L16 5.6L16 6.7ZM21.6 6.8L22 6.5L22.3 6.2L22.4 5.9L22.5 5.6L21 4.9L19.4 4.4L17.7 4L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L17.5 4.4L18.9 5L20.3 5.8ZM21.6 4.3L21.2 4.1L20.6 3.9L18.7 3.3L18.5 3.3L17.7 3.3L16.8 3.5L16 3.9L16 3.9L16 3.9L16 3.9L16 3.9L17.5 3.7L18.9 3.7L20.3 3.9Z';

const R: Record<string, string> = {
  ...ICONES_MASSA_TERRENO,
  ...ICONES_MEP,
  spotElevation:
    '<circle class="ic-s1" cx="16" cy="18" r="8"/>' +
    p('s3', 'M16 10A8 8 0 0 1 24 18H16Z') +
    p('s3', 'M16 26A8 8 0 0 1 8 18H16Z') +
    p('ln', 'M5 18H27M16 7V29') +
    p('ac', 'M16 10L21 5H29'),
  spotCoordinate:
    '<circle class="ic-s1" cx="16" cy="16" r="7"/>' +
    p('ln', 'M16 3V29M3 16H29') +
    p('fa', 'M16 3L13.5 7H18.5ZM29 16L25 13.5V18.5Z') +
    '<circle class="ic-ac" cx="16" cy="16" r="2.5"/>',
  revisionCloud:
    p('bl', 'M8 23A4.5 4.5 0 0 1 6.5 14.5A5.5 5.5 0 0 1 16 9A5.5 5.5 0 0 1 25.5 14.5A4.5 4.5 0 0 1 24 23Z') +
    p('ac', 'M8 23A4.5 4.5 0 0 1 6.5 14.5A5.5 5.5 0 0 1 16 9A5.5 5.5 0 0 1 25.5 14.5A4.5 4.5 0 0 1 24 23Z'),
  northArrow:
    '<circle class="ic-s1" cx="16" cy="18" r="10"/>' +
    p('fa', 'M16 6L21 20L16 17Z') +
    p('s2', 'M16 6L11 20L16 17Z') +
    '<text class="ic-tx" x="16" y="7.5" text-anchor="middle">N</text>',
  tagRoom:
    p('bl', 'M4 5H28V27H4Z') +
    p('s1', 'M8 12H24V20H8Z') +
    p('ac', 'M11 16H21'),
  ...ICONES_MASSA_TERRENO,
  roomsep: p('s1', 'M3 3H29V29H3Z') + p('bl', 'M7 11H25V25H7Z') + p('ln', 'M1 18H31'),
  // Seleção e edição
  select: p('s1', 'M8 3V24L13 19L16.5 27L19.8 25.6L16.5 18.2L23 18Z'),
  // Conferência (E6) e cadeado "acompanhar o tamanho" (E8): traço laranja, legível em 14–28 px.
  check: p('ac', 'M5 17L12 24L27 7'),
  lock: p('s2', 'M9 14H23V28H9Z') + p('s3', 'M12 14V10A4 4 0 0 1 20 10V14H18V10A2 2 0 0 0 14 10V14Z') + p('ln', 'M9 21H23'),
  // Câmera (aba Render): corpo com viewfinder, lente e clarão.
  render:
    p('s2', 'M3 10H11L13.5 6.5H18.5L21 10H29V27H3Z') +
    '<circle class="ic-s1" cx="16" cy="18.5" r="6"/>' +
    p('ac', 'M16 12.5A6 6 0 1 1 16 24.5A6 6 0 1 1 16 12.5Z') +
    '<circle class="ic-fa" cx="16" cy="18.5" r="2.4"/>' +
    p('ln', 'M23 13.5H26'),
  move: p('s1', 'M11 11H21V21H11Z') + p('ln', 'M16 7V11M16 21V25M7 16H11M21 16H25') + p('fa', 'M16 2L12 7H20ZM16 30L12 25H20ZM2 16L7 12V20ZM30 16L25 12V20Z'),
  copy: p('s3', 'M3 3H19V19H3Z') + p('s1', 'M12 12H28V28H12Z') + p('ac', 'M20 15V25M15 20H25'),
  rotate: p('s1', 'M12 12H20V20H12Z', 'transform="rotate(20 16 16)"') + p('ac', 'M27 16A11 11 0 1 1 21.5 6.5') + p('ac', 'M17 7L21.5 6.5L19.5 2.5'),
  mirror: p('ln ic-ds', 'M16 2V30') + p('s1', 'M13 8L4 24H13Z') + p('s3', 'M19 8L28 24H19Z'),
  array: ['3 5', '12.5 5', '22 5', '3 14', '12.5 14', '22 14'].map((o) => { const [x, y] = o.split(' ').map(Number) as [number, number]; return p('s1', `M${x} ${y}H${x + 7}V${y + 7}H${x}Z`); }).join('') + p('ac', 'M3 26H29M3 24V28M29 24V28'),
  parallel: p('s2', 'M3 4H29V10H3Z') + p('s2', 'M3 22H29V28H3Z') + p('fa', 'M16 11L13 15H19ZM16 21L13 17H19Z'),
  offset: p('ln', 'M4 28V5H28') + p('ac', 'M10 28V11H28M5 20H9'),
  trim: p('ln2', 'M3 20H20V4') + p('ac ic-ds', 'M20 20H29M20 20V29'),
  align: p('ac', 'M6 3V29') + p('s2', 'M9 5H27V11H9Z') + p('s2', 'M9 13H21V19H9Z') + p('s2', 'M9 21H25V27H9Z'),
  joins: p('s2', 'M3 12H11V4H21V12H29V20H21V28H11V20H3Z') + p('ac', 'M11 12H21V20H11Z'),
  split: p('s2', 'M3 11H13V21H3Z') + p('s2', 'M19 11H29V21H19Z') + p('ac ic-ds', 'M16 4V28'),
  measure: `<g transform="rotate(-35 16 16)">${p('s1', 'M1 11H31V21H1Z')}${p('ln', 'M6 11V16M11 11V14M16 11V16M21 11V14M26 11V16')}</g>`,
  rehost: p('s3', 'M3 5H9V27H3Z') + p('s3', 'M23 5H29V27H23Z') + p('ac', 'M12 11H20M20 21H12') + p('fa', 'M21 11L17 8V14ZM11 21L15 18V24Z'),
  attachroof: p('s1', 'M3 15L16 5L29 15Z') + p('s2', 'M6 15H26V28H6Z') + p('ac', 'M16 25V19') + p('fa', 'M16 16L12.5 20.5H19.5Z'),
  detachroof: p('s1', 'M3 10L16 2L29 10Z') + p('s2', 'M6 19H26V29H6Z') + p('ac', 'M16 12V16') + p('fa', 'M16 18L12.5 13.5H19.5Z'),
  detachall: p('s1', 'M3 10L16 2L29 10Z') + p('s2', 'M6 19H26V29H6Z') + p('ac', 'M10 14L22 26M22 14L10 26'),
  sametype: p('bl', 'M4 4H14V14H4Z') + p('bl', 'M18 4H28V14H18Z') + p('bl', 'M4 18H14V28H4Z') + p('bl', 'M18 18H28V28H18Z'),
  samename: p('s1', 'M3 7H29V25H3Z') + '<text class="ic-tx" x="16" y="20" text-anchor="middle">Aa</text>',

  // Editar perímetro (Revit: contorno em L com lápis): L azul com traço laranja e vértices, lápis cinza com ponta laranja.
  editperimeter: p('bl', 'M3 4H17V13H24V24H3Z') + p('ac', 'M3 4H17V13H24V24H3Z') + p('fa', 'M1.8 2.8H4.2V5.2H1.8ZM15.8 2.8H18.2V5.2H15.8ZM15.8 11.8H18.2V14.2H15.8Z') + p('s1', 'M16.6 22.6L24.6 14.6L27.4 17.4L19.4 25.4Z') + p('s3', 'M24.6 14.6L26.2 13L29 15.8L27.4 17.4Z') + p('s3', 'M16.6 22.6L19.4 25.4L13.5 28.5Z') + p('fa', 'M15.2 25.3L16.7 26.8L13.5 28.5Z'),

  // Elementos de arquitetura
  // Parede: longa e fina, com fiadas de tijolo na frente (lê como parede, não como cubo) e o eixo laranja com seta (a ferramenta desenha ao longo dele).
  wall:
    p('s1', 'M3 8L7 5H29L25 8Z') +
    p('s2', 'M3 8H25V23H3Z') +
    p('s3', 'M25 8L29 5V20L25 23Z') +
    p('ln', 'M3 13H25M3 18H25M9 8V13M16 8V13M22 8V13M6 13V18M12.5 13V18M19 13V18M9 18V23M16 18V23M22 18V23') +
    p('ac', 'M3 28H22') +
    p('fa', 'M21 25.5L28 28L21 30.5Z'),
  door: p('s3', 'M8 4H24V28H8Z') + p('s2', 'M8 4L19 6.5V30L8 28Z') + '<circle class="ic-fa" cx="16" cy="18" r="1.3"/>',
  front: p('s2', 'M5 4H27V28H5Z') + p('s1', 'M8 7H24V25H8Z') + p('ln', 'M16 7V25') + p('ac', 'M11 15V17M21 15V17'),
  window: p('s2', 'M5 3H27V26H5Z') + p('gl', 'M8 6H15V13H8Z') + p('gl', 'M17 6H24V13H17Z') + p('gl', 'M8 15H15V22H8Z') + p('gl', 'M17 15H24V22H17Z') + p('s3', 'M3 26H29V29H3Z'),
  floor: p('bl', 'M3 14L16 7L29 14L16 21Z') + p('s2', 'M3 14L16 21V25L3 18Z') + p('s3', 'M16 21L29 14V18L16 25Z'),
  slab: p('s1', 'M3 11L16 4L29 11L16 18Z') + p('s2', 'M3 11L16 18V28L3 21Z') + p('s3', 'M16 18L29 11V21L16 28Z'),
  ceiling: p('ln', 'M5 4H27M9 4V13.8M16 4V10M23 4V13.8') + p('bl', 'M3 17L16 10L29 17L16 24Z') + p('ln', 'M9.5 13.5L22.5 20.5M22.5 13.5L9.5 20.5'),
  roof: p('s1', 'M13 10L21 5L31 21L23 26Z') + p('s2', 'M3 26L13 10L23 26Z'),
  slope: p('s3', 'M21 26V12L27 8V22Z') + p('s1', 'M3 26L21 12L27 8L9 22Z') + p('s2', 'M3 26H21V12Z'),
  roofarrow: p('s1', 'M3 24L9 10H29L23 24Z') + p('ac', 'M12 21L19 13M19 13H14.8M19 13V17.2'),
  roofextrusion: p('s3', 'M21 16L28 12V22L21 26Z') + p('s1', 'M3 16Q12 4 21 16L28 12Q19 0 10 12Z') + p('s2', 'M3 26V16Q12 4 21 16V26Z') + p('ac', 'M3 16Q12 4 21 16'),
  stair: p('s2', 'M3 27V20H11V14H19V8H29V27Z'),
  stairrun: p('s1', 'M6 3H26V29H6Z') + p('ln', 'M6 9H26M6 14H26M6 19H26M6 24H26') + p('ac', 'M16 27V9') + p('fa', 'M12 11L16 5L20 11Z'),
  room: p('s1', 'M3 3H29V29H3Z') + p('bl', 'M7 11H25V25H7Z') + p('ln', 'M7 11L25 25M25 11L7 25'),
  dimension: p('ln', 'M5 6V24M27 6V24M5 18H27') + p('ac', 'M3 20L7 16M25 20L29 16') + '<text class="ic-tx" x="16" y="15" text-anchor="middle">12</text>',
  angularDimension: p('ac', 'M5 26H28M5 26L25 7') + p('ac ic-ds', 'M22 26A17 17 0 0 0 18 14') + '<text class="ic-tx" x="22" y="18" text-anchor="middle">30°</text>',
  text: p('ln2', 'M6 27L16 5L26 27M10 20H22'),
  detailLine: p('ln2', 'M4 24L11 9L18 21L27 7') + p('ac', 'M3 27H29'),
  filledRegion: p('bl', 'M5 5H27V27H5Z') + p('ln', 'M5 5L27 27M27 5L5 27'),

  // Documentação e vista
  tag: p('s2', 'M3 6H17L28 17L17 28L3 17Z') + '<circle class="ic-ac" cx="10" cy="13" r="1.5"/>',
  cotasAuto: p('ln', 'M4 4V18M14 4V18M28 4V18M4 14H28') + p('ac', 'M2 16L6 12M12 16L16 12M26 16L30 12') + p('s2', 'M4 21H28V29H4Z') + p('fa', 'M21 3L22 6L25 7L22 8L21 11L20 8L17 7L20 6Z'),
  // Corte: a MARCA DE PLANTA de um lado só — triângulo completo (base 2·r·√2, vértice a r·√2) com a bolha inscrita,
  // preenchido SÓ na parte do triângulo que fica fora da bolha, como as bandeiras de `sectionMarkGeometry`. A base do
  // triângulo aparece apenas de fora da bolha (dentro dela seria a divisória, que fazia o círculo parecer cortado).
  // Bolha grande: centro (16, 19), r = 9 — ocupa o quadro como os outros ícones. Pontos dos gomos gerados pelo
  // próprio resolvedor, normalizados por r.
  section:
    '<path fill="var(--ic-ink)" d="M28.73 19L22.36 12.64L22.96 13.29L23.48 14L23.94 14.76L24.32 15.56L24.61 16.39L24.83 17.24L24.96 18.12L25 19ZM3.27 19L9.64 12.64L9.04 13.29L8.52 14L8.06 14.76L7.68 15.56L7.39 16.39L7.17 17.24L7.04 18.12L7 19ZM16 6.27L9.64 12.64L11 11.52L12.56 10.68L14.24 10.17L16 10L17.76 10.17L19.44 10.68L21 11.52L22.36 12.64Z"/>' +
    p('ln2', 'M3.27 19L16 6.27L28.73 19') +
    p('ln2', 'M3.27 19H7M25 19H28.73') +
    p('ln2', 'M7 19A9 9 0 1 1 25 19A9 9 0 1 1 7 19Z'),
  plan: p('s1', 'M4 4H28V28H4Z') + p('ln2', 'M16 4V16H28M4 21H12') + p('ac', 'M12 21A6 6 0 0 1 18 27'),
  fit: p('ln2', 'M4 11V4H11M21 4H28V11M28 21V28H21M11 28H4V21') + p('s1', 'M11 11H21V21H11Z'),
  grid: p('ln', 'M10 9V29M22 9V29M9 15H29M9 23H29') + '<circle class="ic-s1" cx="10" cy="6" r="3"/><circle class="ic-s1" cx="22" cy="6" r="3"/><circle class="ic-s1" cx="6" cy="15" r="3"/><circle class="ic-s1" cx="6" cy="23" r="3"/>',
  mesh: p('ln', 'M4 10L16 3L28 10V23L16 30L4 23ZM4 10L16 17L28 10M16 17V30') + '<circle class="ic-s1" cx="16" cy="17" r="3"/>',
  cube: p('s1', 'M16 3L28 10L16 17L4 10Z') + p('s2', 'M4 10L16 17V30L4 23Z') + p('s3', 'M16 17L28 10V23L16 30Z'),
  sun: '<circle class="ic-fa" cx="16" cy="16" r="6"/>' + p('ac', 'M16 3V7M16 25V29M3 16H7M25 16H29M7 7L9.5 9.5M22.5 22.5L25 25M7 25L9.5 22.5M22.5 9.5L25 7'),
  layers: p('s3', 'M3 21L16 15L29 21L16 27Z') + p('s2', 'M3 15L16 9L29 15L16 21Z') + p('bl', 'M3 9L16 3L29 9L16 15Z'),
  materialSphere: '<circle cx="16" cy="16" r="13" fill="var(--accent)"/>' + `<path fill="var(--accent-fg)" d="${ESFERA_XADREZ}"/>` + '<circle cx="16" cy="16" r="13" fill="url(#ic-esfera-volume)"/>' + '<ellipse cx="11.6" cy="10.2" rx="3.2" ry="2.2" transform="rotate(-35 11.6 10.2)" fill="url(#ic-esfera-brilho)"/>' + '<circle class="ic-ln" cx="16" cy="16" r="13"/>',
  paintBucket:
    p('s2', 'M11 8L21 16L14 25L4 17Z') +
    p('s3', 'M11 8L21 16L19 18L9 10Z') +
    p('s1', 'M11 8L14.5 10.8L7.5 19.8L4 17Z') +
    p('ln', 'M10 11C8.5 5 15.5 3.5 18.5 9') +
    p('fa', 'M21 16C25 18 26.5 21 26.5 23.8A2.7 2.7 0 0 1 21.1 23.8C21.1 21.3 21.6 18.8 21 16Z') +
    p('ac', 'M19 28H28'),
  faceStudio:
    p('s1', 'M4 7L27 4V25L4 28Z') +
    p('bl', 'M8 10.5L17.5 9.2V19.5L8 21Z') +
    p('ac', 'M8 10.5L17.5 9.2V19.5L8 21Z') +
    '<circle class="ic-ac" cx="21" cy="17.5" r="3.5"/>' +
    p('fa', 'M6.8 9.3H9.2V11.7H6.8ZM16.3 8H18.7V10.4H16.3ZM16.3 18.3H18.7V20.7H16.3ZM6.8 19.8H9.2V22.2H6.8Z'),
  schedule: p('s1', 'M4 5H28V27H4Z') + p('s3', 'M4 5H28V11H4Z') + p('ln', 'M4 17H28M4 22H28M13 11V27'),
  type: p('s1', 'M4 5H28V12H4Z') + p('s3', 'M4 14H28V19H4Z') + p('s2', 'M4 21H28V28H4Z'),

  // Faixa completa (padrão Revit): botões de ferramentas que ainda não existem usam `soon` (quadro tracejado).
  soon: p('s1', 'M5 5H27V27H5Z') + p('ln ic-ds', 'M10 10H22V22H10Z'),
  props: p('s1', 'M5 4H27V28H5Z') + p('ln', 'M9 10H23M9 15H23M9 20H18') + p('ac', 'M9 25H14'),
  paste: p('s2', 'M7 6H25V28H7Z') + p('s3', 'M12 3H20V8H12Z') + p('ln', 'M11 14H21M11 18H21M11 22H17'),
  cut: p('s2', 'M4 12H28V22H4Z') + p('ac ic-ds', 'M2 17H30'),
  // Recortar (área de transferência): pasta com tesoura, para não se confundir com Cortar geometria.
  cutscissors: p('s2', 'M3 8H12L15 11H29V27H3Z') + p('s3', 'M3 8H12L15 11H3Z') + p('ac', 'M21 14L28 21M21 22L28 15') + '<circle class="ic-fa" cx="19" cy="13.5" r="2.2"/><circle class="ic-fa" cx="19" cy="22.5" r="2.2"/><circle class="ic-ac" cx="24" cy="18" r="1.2"/>',
  hide: p('s1', 'M2 16C8 6 24 6 30 16C24 26 8 26 2 16Z') + p('ac', 'M5 27L27 5'),
  eye: p('s1', 'M2 16C8 6 24 6 30 16C24 26 8 26 2 16Z') + p('bl', 'M16 11A5 5 0 1 0 16 21A5 5 0 1 0 16 11Z'),
  component: p('s1', 'M4 9L9 5H27L22 9Z') + p('s2', 'M4 9H22V27H4Z') + p('s3', 'M22 9L27 5V23L22 27Z') + p('ln', 'M13 9V27M10.5 16V19M15.5 16V19'),
  componentLibrary: p('s1', 'M3 4H29V28H3Z') + p('s2', 'M3 4H29V9H3Z') + p('bl', 'M6 12H14V18H6ZM18 12H26V18H18ZM6 21H14V25H6Z') + p('s3', 'M18 21H26V25H18Z'),
  componentGroup: p('s2', 'M4 8H14V22H4Z') + p('s3', 'M18 10H28V24H18Z') + p('ac', 'M3 5H29V27H3Z'),
  componentUngroup: p('s2', 'M3 9H12V23H3Z') + p('s3', 'M20 9H29V23H20Z') + p('ac', 'M14 16H18M12 13L9 16L12 19M20 13L23 16L20 19'),
  familyEditor: p('s2', 'M4 5H22V28H4Z') + p('s1', 'M4 11H22M13 11V28M4 8H22M11 18V21M15 18V21M11 7.5H15') + p('ac', 'M26 5V28M26 5H29M26 10H28M26 15H29M26 20H28M26 25H29M26 28H29'),
  componentBudget: p('s1', 'M5 4H27V28H5Z') + p('bl', 'M8 8H24V12H8Z') + p('ln', 'M8 16H20M8 20H18M8 24H15') + p('fa', 'M21 17H26V25H21Z'),
  componentRun: p('s3', 'M3 5H29V9H3Z') + p('s2', 'M4 10H11V20H4ZM12.5 10H19.5V20H12.5ZM21 10H28V20H21Z') + p('ac', 'M4 25H26') + p('fa', 'M29 25L24 22V28Z'),
  column: p('s2', 'M11 3H21V29H11Z') + p('s3', 'M8 26H24V29H8Z') + p('s3', 'M8 3H24V6H8Z'),
  beam: p('s2', 'M3 11H29V19H3Z') + p('s3', 'M3 19H29V23H3Z'),
  footing: p('s3', 'M4 22L16 28L28 22V25L16 31L4 25Z') + p('s2', 'M4 19L16 25L28 19V22L16 28L4 22Z') + p('s1', 'M4 19L16 25L28 19L16 13Z') + p('s3', 'M12 12V17H16V14H20V12Z') + p('s2', 'M12 12H16V17H12Z') + p('s1', 'M12 12L16 10L20 12V17H12Z'),
  brace: p('s3', 'M4 4H28V8H4Z') + p('s3', 'M4 24H28V28H4Z') + p('s3', 'M4 8H8V24H4Z') + p('s3', 'M24 8H28V24H24Z') + p('bl', 'M8 8L24 24M24 8L8 24') + p('ac', 'M14 14L18 18M18 14L14 18'),
  truss: p('s2', 'M3 6H29V9H3Z') + p('s2', 'M3 23H29V26H3Z') + p('ln2', 'M5 9L11 23M11 23L17 9M17 9L23 23M23 23L27 9') + p('bl', 'M8 9H14V23H8Z') + p('bl', 'M20 9H26V23H20Z'),
  beamsystem: p('ln2', 'M4 6H28V26H4Z') + p('s2', 'M4 9H28V12H4Z') + p('s2', 'M4 16H28V19H4Z') + p('s2', 'M4 23H28V26H4Z') + p('bl', 'M10 6V26M22 6V26'),
  rebar: p('ac', 'M7 7H25V25H7Z') + p('fa', 'M9 9H13V13H9Z') + p('fa', 'M19 9H23V13H19Z') + p('fa', 'M9 19H13V23H9Z') + p('fa', 'M19 19H23V23H19Z') + p('ln2', 'M11 11H21V21H11Z'),
  shaft: p('s3', 'M4 8L16 14L28 8V11L16 17L4 11Z') + p('s2', 'M4 8L16 14V26L4 20Z') + p('s1', 'M16 14L28 8V20L16 26Z') + p('ac ic-ds', 'M7 13L25 21M25 13L7 21'),
  connection: p('s3', 'M4 10H16V22H4Z') + p('s2', 'M16 10H28V22H16Z') + p('bl', 'M10 6H22V26H10Z') + p('fa', 'M12 8H14V10H12Z') + p('fa', 'M18 8H20V10H18Z') + p('fa', 'M12 22H14V24H12Z') + p('fa', 'M18 22H20V24H18Z'),
  ramp: p('s1', 'M3 26L29 12V26Z') + p('ac', 'M8 22L22 16'),
  // Vegetação (0.3.0): árvore, pincel de espalhamento (pontos dentro de um disco) e trepadeira na parede.
  planta: p('s3', 'M16 3C23 3 27 8 27 13C27 18 23 21 16 21C9 21 5 18 5 13C5 8 9 3 16 3Z') + p('ln2', 'M16 21V29M12 29H20'),
  pincel: p('s1', 'M16 4A12 12 0 1 1 15.9 4Z') + p('ac', 'M10 12H12M18 9H20M14 17H16M21 18H23M11 21H13'),
  trepadeira: p('s2', 'M4 4H12V28H4Z') + p('s3', 'M14 26C14 20 19 20 19 15C19 10 24 10 24 5M19 15C23 15 27 13 28 10M14 20C10 18 8 15 8 12'),
  railing: p('ln2', 'M4 9H28') + p('s2', 'M6 9V26M12 9V26M18 9V26M24 9V26') + p('ln', 'M4 26H28'),
  level: p('ln ic-ds', 'M2 21H30') + p('s3', 'M5 9L11 15H-1Z') + p('ac', 'M8 21V8'),
  curtain: p('gl', 'M4 4H28V28H4Z') + p('ln', 'M12 4V28M20 4V28M4 12H28M4 20H28'),
  opening: p('s2', 'M4 4H28V28H4Z') + p('bl', 'M11 11H21V21H11Z'),
  sheet: p('s1', 'M6 3H26V29H6Z') + p('bl', 'M9 7H23V19H9Z') + p('ln', 'M9 23H23M9 26H18'),
  link: p('s1', 'M3 10H17V22H3Z') + p('s3', 'M15 10H29V22H15Z'),
  detail: p('ln2', 'M5 6H27M5 12H27M5 18H21M5 24H15'),
  // Pena/caneta técnica em diagonal (Conjuntos de penas, no menu Gerenciar).
  pen: p('s1', 'M22 4L28 10L12 26L5 27L6 20Z') + p('ln', 'M19 7L25 13') + p('ac', 'M6 20L12 26L5 27Z'),
  tl: '<text class="ic-tx" x="16" y="21" text-anchor="middle" style="font-size:15px">TL</text>',
  scale: '<text class="ic-tx" x="16" y="21" text-anchor="middle" style="font-size:12px">1:n</text>',
  style: p('s1', 'M16 3L28 10L16 17L4 10Z') + p('s2', 'M4 10L16 17V30L4 23Z') + p('s3', 'M16 17L28 10V23L16 30Z'),
  crop: p('ln2', 'M9 3V23H29M3 9H23V29'),
  isolate: p('s1', 'M3 10H17V22H3Z') + p('ac', 'M22 8L28 14L22 20'),
  funnel: p('s3', 'M3 5H29L19 17V28L13 24V17Z'),
  nav: p('ln2', 'M16 4A12 12 0 1 0 16 28A12 12 0 1 0 16 4ZM16 8V24M8 16H24'),
  zoom: p('ln2', 'M13 5A8 8 0 1 0 13 21A8 8 0 1 0 13 5ZM19 19L28 28M9 13H17M13 9V17'),
  search: p('ln2', 'M13 5A8 8 0 1 0 13 21A8 8 0 1 0 13 5ZM19 19L28 28'),
  user: p('s3', 'M16 4A5 5 0 1 0 16 14A5 5 0 1 0 16 4Z') + p('s2', 'M5 28C5 19 27 19 27 28Z'),
  // Barra de acesso rápido (sólidos coloridos pequenos, como no Revit).
  qopen: p('s2', 'M3 8H13L16 11H29V26H3Z') + p('ac', 'M3 26L7 15H31L27 26'),
  qsave: p('s2', 'M5 4H24L28 8V28H5Z') + p('bl', 'M9 4H21V12H9Z') + p('s1', 'M9 17H24V28H9Z'),
  qundo: p('ac', 'M12 10L5 16L12 22M5 16H20A6 6 0 0 1 20 28H14'),
  qredo: p('ac', 'M20 10L27 16L20 22M27 16H12A6 6 0 0 0 12 28H18'),
  qhelp: p('bl', 'M16 3A13 13 0 1 0 16 29A13 13 0 1 0 16 3Z') + '<text class="ic-tx" x="16" y="22" text-anchor="middle" style="font-size:17px;fill:#fff">?</text>',
  qclose: p('ac', 'M7 7L25 25M25 7L7 25'),
};

/** Glifos simples de interface (arquivo, setas, editar…), no traço contínuo de antes. */
const P: Record<string, string> = {
  elevation: 'M3 20h18M5 20V6h14v14M8 20v-6h8v6M8 10h2m4 0h2',
  levels: 'M3 6h18M3 12h18M3 18h18M6 4v4m12-4v4m-9 2v4m6-4v4m-9 4v4m12-4v4',
  moon: 'M20 14a8 8 0 1 1-10-10 7 7 0 0 0 10 10z',
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  redo: 'M15 14l5-5-5-5m5 5H10a6 6 0 0 0 0 12h3',
  save: 'M4 3h13l3 3v15H4zM8 3v6h8V3M8 21v-7h8v7',
  open: 'M3 7h6l2 2h10v10H3zM3 7V5h6l2 2',
  plus: 'M12 5v14M5 12h14',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5m4-5v5',
  file: 'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7m-7 4h7',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4M4 20l1-4',
  chevron: 'M9 6l6 6-6 6',
  play: 'M7 5L19 12L7 19Z',
  pause: 'M7 5H10.5V19H7ZM13.5 5H17V19H13.5Z',
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  people: 'M8.5 10.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 19c0-4.5 12-4.5 12 0M15.5 10a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM16 13.5c1.8.5 3.5 2 3.5 4.5',
  book: 'M12 6c-3-2-6-2-9-1.5v13.5c3-.45 6-.45 9 1.5 3-1.95 6-1.95 9-1.5V4.5c-3-.5-6-.5-9 1.5zM12 6v13.5',
  viewGrid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  viewList: 'M4 6h16M4 12h16M4 18h16',
  up: 'M6 14l6-6 6 6M12 8v12',
  down: 'M6 10l6 6 6-6M12 16V4',
  close: 'M6 6l12 12M18 6 6 18',
  star: 'M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9z',
  starFilled: 'M12 3.5l2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6L3.3 9.9l6-.9zM12 8v8',
  eyedropper: 'M18.5 3.5a2.1 2.1 0 0 1 3 3l-2.6 2.6 1.4 1.4-1.4 1.4-1.4-1.4-7.9 7.9c-.6.6-1.4 1-2.2 1.1L4.5 20l.5-2.9c.1-.8.5-1.6 1.1-2.2l7.9-7.9-1.4-1.4L14 4.2l1.4 1.4z',
  help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 1-1 1.7M12 17h.01',
  shield: 'M12 3l7 3v5c0 4.4-3 8.1-7 10-4-1.9-7-5.6-7-10V6z',
  shieldCheck: 'M12 3l7 3v5c0 4.4-3 8.1-7 10-4-1.9-7-5.6-7-10V6zM8.5 12l2.5 2.5 4.5-5',
  warning: 'M12 3l9.5 17h-19zM12 9v5M12 17h.01',
  reset: 'M4 12a8 8 0 1 0 2.3-5.6L4 9M4 4v5h5',
  lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v9H5z',
  unlock: 'M7 11V7a5 5 0 0 1 9.5-2M5 11h14v9H5z',
  duplicate: 'M8 8h12v12H8zM4 16V4h12',
  stop: 'M6 6h12v12H6z',
  cameraAdd: 'M4 8h4l2-2h4l2 2h4v11H4zM12 10.5v6M9 13.5h6',
  studioLight: 'M12 4v2M12 18v2M4 12h2M18 12h2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  studioNeutral: 'M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 4v16',
  studioDark: 'M19 14a7 7 0 1 1-9-9 5.5 5.5 0 0 0 9 9z',
  path3d: 'M4 18C8 6 16 18 20 6M4 18h.01M20 6h.01',
  film: 'M3 5h18v14H3zM7 5v14M17 5v14M3 9.5h4M3 14.5h4M17 9.5h4M17 14.5h4',
  image: 'M4 5h16v14H4zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM4 16l4.5-4.5 3.5 3.5 3-2.5 5 3.5',
  folder: 'M3 6h6l2 2h10v10H3z',
  download: 'M12 4v11M7 11l5 5 5-5M5 19h14',
  playSmall: 'M7 5l12 7-12 7z',
  pauseSmall: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  targetJump: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  sunSmall: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 3v2M12 19v2M3 12h2M19 12h2',
  focus: 'M4 8V4h4M16 4h4v4M20 16v4h-4M8 20H4v-4M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  chevronDown: 'M6 9l6 6 6-6',
  chevronRight: 'M9 6l6 6-6 6',
  scenesImport: 'M4 7h10v10H4zM17 10l3 2-3 2M13 12h7',
  sparkles: 'M12 3l1.5 4.5L18 9l-4.5 1.5L12 15l-1.5-4.5L6 9l4.5-1.5zM18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z',
};

/** Degradês compartilhados pelos ícones sombreados: renderizar uma vez na raiz da aplicação. */
export function IconDefs(): ReactElement {
  const g = (id: string, a: string, b: string): ReactElement => (
    <linearGradient id={`ic-${id}`} x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor={a} />
      <stop offset="1" stopColor={b} />
    </linearGradient>
  );
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true" focusable="false">
      <defs>
        {g('g1', '#ffffff', '#e3e6e9')}
        {g('g2', '#e9ecee', '#bfc5ca')}
        {g('g3', '#b9bfc5', '#8a9198')}
        {g('gb', '#d6ebfc', '#4f9fe0')}
        {g('gg', '#e3ebf2', '#a6b9ca')}
        <radialGradient id="ic-esfera-volume" cx="0.38" cy="0.32" r="0.85">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.32} />
          <stop offset="0.35" stopColor="#ffffff" stopOpacity={0} />
          <stop offset="0.62" stopColor="var(--accent-soft)" stopOpacity={0} />
          <stop offset="1" stopColor="var(--accent-soft)" stopOpacity={0.7} />
        </radialGradient>
        <radialGradient id="ic-esfera-brilho" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity={0.95} />
          <stop offset="1" stopColor="#ffffff" stopOpacity={0} />
        </radialGradient>
      </defs>
    </svg>
  );
}

/** Há um desenho registrado com este nome (sombreado em `R` ou traço simples em `P`)? */
export function hasIcon(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(R, name) || Object.prototype.hasOwnProperty.call(P, name);
}

export function Icon({ name, size = 20 }: { name: string; size?: number }): ReactElement {
  const shaded = R[name];
  if (shaded !== undefined) {
    // Marcação estática deste arquivo (nunca vem de dados do usuário).
    return <svg className="ic" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true" dangerouslySetInnerHTML={{ __html: shaded }} />;
  }
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={P[name] ?? ''} />
    </svg>
  );
}
