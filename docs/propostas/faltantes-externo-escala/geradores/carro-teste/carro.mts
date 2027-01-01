import { novo, spec, ARCOS, TOPO, BASE, LARG, CX, L, P, A, EIXO_F, EIXO_T, R_RODA, R_ARCO, CORTES, secao, topo, larg } from './forma.mts';
import { historia, vazio } from './story.mts'; import { recortes, miolo, rodas, resto, JAN_F, JAN_T, PNEU, PARA_BRISA } from './pecas.mts';
type P3 = [number, number, number];
/** x da lateral esquerda na altura z */
const xs = (y: number, z: number) => { const s = secao(y); let m = 0; for (let i = 1; i < s.length; i++) { const [a, b] = [s[i - 1]!, s[i]!]; if ((a[1]! - z) * (b[1]! - z) <= 0 && a[1] !== b[1]) m = Math.max(m, a[0]! + ((b[0]! - a[0]!) * (z - a[1]!)) / (b[1]! - a[1]!)); } return CX - m - 4; };
const lado = (p: number[][]): P3[] => p.map((q) => [xs(q[0]!, q[1]!), q[0]!, q[1]!]);
const fam = (b: any) => structuredClone(b.familia());
const BARRO = 'comp_cinza_neutro';
// 1) so o volume  2) com arcos  3) com recortes (no cinza)  4) pronto
const a1 = await novo(); await a1.chamar('criador.contornos', spec({ material: BARRO }) as any);
const a2 = await novo(); await a2.chamar('criador.contornos', spec({ material: BARRO, arcos: ARCOS }) as any);
const soLatas = recortes.filter((r) => /janela|coluna|para|vigia|porta|capo/.test(r.id));
const a3 = await novo(); await a3.chamar('criador.contornos', spec({ material: BARRO, arcos: ARCOS, recortes: soLatas }) as any); await a3.chamar('criador.contornos', miolo as any);
const f3 = fam(a3); await a3.chamar('criador.lote', { corpos: rodas as any }); const f5 = fam(a3);
const a4 = await novo(); const r4: any = await a4.chamar('criador.contornos', spec({ arcos: ARCOS, recortes }) as any); await a4.chamar('criador.contornos', miolo as any);
const vg = (id: string, m: string, t: number[], p: number[]) => ({ id, material: m, forma: { tipo: 'caixa', tamanho: t }, posicao: p });
const x0 = CX - 1250, y0 = -450;
await a4.chamar('criador.lote', { corpos: [...rodas, ...resto, vg('v_piso', 'mat_preto_fosco', [3100, 5900, 2], [x0 - 300, y0 - 350, 0]), vg('v_e', 'comp_placa_branco', [100, 5000, 1], [x0 - 50, y0, 2]), vg('v_d', 'comp_placa_branco', [100, 5000, 1], [x0 + 2450, y0, 2]), vg('v_f', 'comp_placa_branco', [2600, 100, 1], [x0 - 50, y0 + 4950, 2])] as any });
console.log('avisos', r4.avisos, 'tri', r4.triangulos);
const h = historia('carro', { L, P, A, az: -50, el: 15, zoom: 1.62 });
const suaveY = (f: (y: number) => number, n = 90) => Array.from({ length: n + 1 }, (_, i) => { const y = (P * i) / n; return [y, f(y)]; });
import { monotona } from '/home/claude/engdennylsonsantos-cloud/hestia/apps/web/src/actions/criador/forma/interpolar.ts';
const cur = (l: number[][]) => monotona(l.map((p) => ({ y: p[0]!, v: p[1]!, ...(p[2] === 1 ? { quina: true } : {}) })));
const ft = cur(TOPO), fb = cur(BASE), fl = cur(LARG);
const nos = (l: number[][], ys: number[], g: (q: number, v: number) => P3): P3[] => ys.map((y) => g(y, cur(l)(y)));
const caixa = { t: 'caixa', min: [0, 0, 0], max: [L, P, A] } as any;
const pt = (pts: P3[]) => pts.map((p) => ({ t: 'linha', pts: [p, p], pontos: true, esp: 1, raio: 5 }));
// 1
h.quadro({ titulo: 'Três linhas: teto, base e largura', ferramenta: 'Curva-guia', modo: 'modelar', familia: vazio(), anot: [caixa,
  { t: 'plano', pts: [[CX, 0, 0], [CX, P, 0], [CX, P, A], [CX, 0, A]] }, { t: 'plano', pts: [[0, 0, 0], [L, 0, 0], [L, P, 0], [0, P, 0]] },
  { t: 'linha', esp: 2, pts: suaveY(fl).map((q) => [CX + q[1]!, q[0]!, 0]), },
  { t: 'linha', pts: suaveY(fl).map((q) => [CX - q[1]!, q[0]!, 0]), cor: 'laranja' },
  { t: 'linha', pts: suaveY(fb).map((q) => [CX, q[0]!, q[1]!]) }, { t: 'linha', pts: suaveY(ft).map((q) => [CX, q[0]!, q[1]!]) },
  ...pt(nos(TOPO, [38, 240, 985, 1500, 2230, 3530, 3900], (y, v) => [CX, y, v])), ...pt(nos(BASE, [80, 1300, 2800, 3930], (y, v) => [CX, y, v])),
  ...pt(nos(LARG, [60, 480, 2200, 3600, 3960], (y, v) => [CX - v, y, 0])).map((x) => ({ ...x, cor: 'laranja' })),
  { t: 'linha', pts: [[CX, 0, 330], [CX, 0, 560]] }, { t: 'linha', pts: [[CX, P, 400], [CX, P, 580]] },
  { t: 'cota', de: [-190, 0, 0], ate: [-190, P, 0], texto: '4000' }, { t: 'selo', p: [CX, 2230, 1480], texto: 'teto', lado: 'cima' }, { t: 'selo', p: [CX, 2000, 178], texto: 'base', lado: 'cima' }, { t: 'selo', p: [CX + fl(420), 420, 0], texto: 'largura espelhada', lado: 'baixo' }] as any });
// 2
const anel = (y: number): P3[] => { const s = secao(y); const i0 = s.findIndex((q, i) => i > 1); const e: P3[] = s.slice(i0).map((q) => [CX - q[0]!, y, q[1]!]); const k = s.findIndex((q) => q[2] === 1); const k2 = s.findIndex((q, i) => i > k && q[2] === 1); const d: P3[] = s.slice(k2).reverse().slice(1).map((q) => [CX + q[0]!, y, q[1]!]); return [...e, ...d]; };
h.quadro({ titulo: 'Cortes de frente criam o volume', ferramenta: 'Casca por cortes', modo: 'modelar', familia: fam(a1), novo: ['carro'], anot: [
  ...CORTES.filter((y) => y > 0 && y < 3950 && y !== 1950).map((y) => ({ t: 'linha', esp: 2, pts: anel(y) })), { t: 'linha', esp: 4, pts: anel(1950), cor: 'laranja' },
  ...[[xs(1950, 620), 620], [xs(1950, 1180), 1180]].map(([x, z]) => ({ t: 'alca', p: [x, 1950, z] })), { t: 'seta', de: [xs(1950, 620) - 30, 1950, 620], ate: [xs(1950, 620) - 420, 1950, 620], texto: 'puxar' }, { t: 'selo', p: [CX, 1950, topo(1950)], texto: '14 cortes', lado: 'cima' }] as any });
// 3
const circ = (cy: number): P3[] => Array.from({ length: 48 }, (_, i) => { const g = (i / 48) * Math.PI * 2; return [CX - larg(cy) - 10, cy + R_ARCO * Math.cos(g), R_RODA + R_ARCO * Math.sin(g)]; });
const fora = CX - larg(EIXO_F);
h.quadro({ titulo: 'Círculo corta o arco das rodas', ferramenta: 'Desenhar e puxar', modo: 'modelar', familia: fam(a2), anot: [
  ...[EIXO_F, EIXO_T].flatMap((c) => [{ t: 'linha', pts: circ(c), fechada: true, cor: 'laranja' }, { t: 'alca', p: [fora - 10, c, R_RODA] }]),
  { t: 'seta', de: [fora - 560, EIXO_F, R_RODA], ate: [fora - 60, EIXO_F, R_RODA] }, { t: 'selo', p: [fora - 560, EIXO_F, R_RODA], texto: 'corta 300', lado: 'baixo' }, { t: 'cota', de: [fora - 10, EIXO_F + 60, R_RODA], ate: [fora - 10, EIXO_T - 60, R_RODA], texto: '2550' }, { t: 'selo', p: [CX + 660, 790, 900], texto: 'vale nos dois lados', lado: 'cima' }] as any });
// 4
const pj = (l: number[][], f: number[]) => f.map((i) => l[i]!);
const vid = ['carro_janela_f', 'carro_janela_t', 'carro_parabrisa', 'carro_janela_f_m', 'carro_janela_t_m', 'carro_vigia'];
const port = recortes.find((r) => r.id === 'porta_f')!.pontos; const portT = recortes.find((r) => r.id === 'porta_t')!.pontos;
h.quadro({ titulo: 'Vidros e portas sobre a curva', ferramenta: 'Recorte na superfície', modo: 'modelar', familia: f3, novo: vid, anot: [
  { t: 'linha', pts: lado(port), fechada: true, cor: 'laranja', esp: 3 }, { t: 'linha', pts: lado(portT), fechada: true, cor: 'laranja', esp: 3 },
  ...pt(lado(pj(port, [3, 10, 18, 23, 25, 28]))).map((x) => ({ ...x, cor: 'laranja' })), ...pt(lado(pj(JAN_F, [3, 10, 17, 25, 39]))),
  { t: 'selo', p: [xs(1750, 300), 1750, 300], texto: 'porta: fresta', lado: 'baixo' }, { t: 'selo', p: [CX + 250, 1330, 1190], texto: 'vidro: recorta e encaixa', lado: 'dir' }] as any });
// 5
const rodaIds = rodas.map((r) => r.id); const PX = PNEU.map((p) => [p[0]!, p[1]!]);
h.quadro({ titulo: 'Roda torneada, repetida 4 vezes', ferramenta: 'Torneado desenhado', modo: 'modelar', familia: f5, novo: rodaIds, anot: [
  { t: 'seta', de: [-60, EIXO_F + 420, R_RODA], ate: [-60, EIXO_T - 420, R_RODA], texto: '' }, { t: 'selo', p: [-60, 2065, R_RODA], texto: 'repete a 2550', lado: 'baixo' }, { t: 'selo', p: [CX + 500, 560, 905], texto: 'espelha', lado: 'dir' },
  { t: 'perfil', caixa: [12, 12, 156, 124], esc: 0.2, dx: 59, texto: 'perfil do pneu', eixo: 'eixo que gira', pts: PX, nos: PX.filter((_, i) => i % 2 === 1) }] as any });
// 6
h.quadro({ titulo: 'Pintado e na vaga', ferramenta: 'Material', modo: 'configurar', familia: fam(a4), zoom: 1.5, alvo: [CX, 2020, 640], anot: [{ t: 'selo', p: [x0, 1350, 0], texto: 'vaga 2,50 × 5,00 m', lado: 'baixo' }] } as any);
h.gravar();
