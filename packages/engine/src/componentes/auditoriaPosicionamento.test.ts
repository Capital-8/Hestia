import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ID_QUADRO_ELETRICO,
  ILUMINACAO,
  ProjectStore,
  ceilingTypeThickness,
  createEmptyProject,
  levelElevation,
  makeCeiling,
  makeWall,
  type Component,
  type Familia,
  type Project,
} from '@hestia/model';
import { comandosDoQuadro, planejarQuadroNaParede } from '../eletrica/quadroEletrico.ts';
import { localizarParedeNoPonto } from '../eletrica/paredeEletrica.ts';
import { caixaLocalDoComponente } from './encaixeProjeto.ts';
import { caixaDoComponente, resolverComponente } from './instancia.ts';
import { ehFamiliaPlaca, planejarPlacaNoPonto } from './placaPosicionamento.ts';

/*
 * Auditoria de posicionamento de todos os elementos elétricos e do preventivo. Para cada família da biblioteca
 * (elétrica, luminárias, pontos, quadro, peças elétricas, eletrodutos/calhas e preventivo) o teste insere o
 * componente em parede reta (face interna e externa), parede inclinada/curva (recusa limpa), teto e piso, nos dois
 * níveis, e mede: contato com a face (< 1 mm, sem penetrar mais que o previsto), altura/rotação, ligações sobre o
 * corpo e apontando para fora, caixa dentro do hospedeiro/espaço, símbolo 2D sobre o corpo 3D e posição nos dois
 * níveis. O quadro de saída é a fonte do relatório de auditoria.
 *
 * Junção elet-hosp (hInst): as cotas de posição das entradas das caixas 4×2, 4×4 e de passagem passam a incluir a altura de
 * instalação padrão da família (0,30 m, 1,10 m e 2,00 m); os valores literais abaixo refletem só esse deslocamento.
 */

const CONEXOES_INCENDIO = new Set(['fam_inc_joelho45', 'fam_inc_joelho90', 'fam_inc_luva', 'fam_inc_reducao', 'fam_inc_registro_gaveta', 'fam_inc_te', 'fam_inc_uniao']);
const PREFIXOS_ELETRICOS = [
  'fam_eletro', 'fam_eletrica', 'fam_eletrocalha', 'fam_caixa_4x2', 'fam_caixa_4x4', 'fam_caixa_octogonal', 'fam_caixa_passagem', 'fam_caixa_telefone',
  'fam_tomada', 'fam_interruptor', 'fam_botao_campainha', 'fam_campainha', 'fam_cigarra', 'fam_medidor', 'fam_minuteria', 'fam_ponto_',
  'fam_sensor_presenca', 'fam_luminaria_', 'fam_refletor', 'fam_lampada_sinalizacao', 'fam_saida_som_', 'fam_relogio_', 'fam_quadro_',
];
const PISO_IDS = new Set([
  'fam_tomada_piso', 'fam_caixa_passagem_piso', 'fam_botao_campainha_piso',
  'fam_inc_extintor_pqs', 'fam_inc_extintor_co2', 'fam_inc_extintor_agua',
  'fam_inc_hidrante_recalque', 'fam_inc_abrigo_gas', 'fam_inc_ponto_encontro', 'fam_luz_piso',
]);
// Peças de sobrepor na parede: o símbolo 2D fica na linha da face e o corpo encostado nela (sobreposição de espessura zero).
const SOBREPOR_PAREDE = new Set(['fam_caixa_passagem', 'fam_caixa_passagem_angulo']);
// Peças embutidas no piso: a tampa fica rente ao piso (topo = 0) e o corpo desce abaixo da face.
const EMBUTIDAS_NO_PISO = new Set(['fam_caixa_passagem_piso']);
const NIVEIS = ['lv_0', 'lv_1'] as const;

function ehAlvo(f: Familia): boolean {
  if (f.id.startsWith('fam_inc_')) return !CONEXOES_INCENDIO.has(f.id);
  return PREFIXOS_ELETRICOS.some((p) => f.id.startsWith(p));
}

function familiasAlvo(): Familia[] {
  const vistos = new Set<string>();
  const out: Familia[] = [];
  for (const f of [...BIBLIOTECA_MEP, ...ILUMINACAO]) {
    if (!ehAlvo(f) || vistos.has(f.id)) continue;
    vistos.add(f.id);
    out.push(f);
  }
  return out;
}

const ALVO = familiasAlvo();

interface CaixaLocal { min: [number, number, number]; max: [number, number, number] }

/** Caixa local canônica da instância (peças resolvidas; famílias só de corpos usam `caixaCorpos`). */
function caixaLocalDe(p: Project, c: Component): CaixaLocal | null {
  const b = caixaLocalDoComponente(p, c);
  return b ? { min: b.min, max: b.max } : null;
}

function pontosDoSimbolo(pr: NonNullable<ReturnType<typeof resolverComponente>['simbolos']>[number]['primitivos'][number]): Array<[number, number]> {
  switch (pr.tipo) {
    case 'linha': return [pr.de, pr.ate];
    case 'polilinha':
    case 'mascara': return pr.pontos;
    case 'circulo':
    case 'arco': return [[pr.centro[0] - pr.raio, pr.centro[1] - pr.raio], [pr.centro[0] + pr.raio, pr.centro[1] + pr.raio]];
    case 'texto': return [pr.posicao];
  }
}

function caixaDosSimbolos(res: ReturnType<typeof resolverComponente>): { minX: number; minY: number; maxX: number; maxY: number } | null {
  let minX = Infinity; let minY = Infinity; let maxX = -Infinity; let maxY = -Infinity;
  for (const s of res.simbolos ?? []) {
    if (!s.vistas.includes('planta') || s.plano !== 'xy') continue;
    for (const pr of s.primitivos) {
      for (const [x, y] of pontosDoSimbolo(pr)) {
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
      }
    }
  }
  return Number.isFinite(minX) ? { minX, minY, maxX, maxY } : null;
}

function projetoCom(f: Familia): ProjectStore {
  const s = new ProjectStore(createEmptyProject('auditoria-eletrica'));
  s.exec({ type: 'upsertFamily', family: structuredClone(f) });
  for (const lv of NIVEIS) {
    s.exec({ type: 'addWall', wall: makeWall({ id: `w_${lv}`, typeId: 'wt_alv14', levelId: lv, a: { x: 0, y: 2 }, b: { x: 8, y: 2 }, height: 2.8 }) });
    s.exec({
      type: 'addCeiling',
      ceiling: makeCeiling({ id: `cf_${lv}`, typeId: 'ct_gesso', levelId: lv, boundary: [{ x: 0, y: 2.2 }, { x: 8, y: 2.2 }, { x: 8, y: 5 }, { x: 0, y: 5 }], heightOffset: 2.6 }),
    });
  }
  return s;
}

function componenteBase(f: Familia, levelId: string, id = 'c'): Component {
  return {
    id, kind: 'component', familyId: f.id, typeId: f.tipoPadrao ?? f.tipos[0]?.id ?? null, levelId, order: 0,
    x: 2, y: 3, z: 0, rotation: 0, mirrored: false, mark: id,
  };
}

function inserirParede(s: ProjectStore, f: Familia, levelId: string, lado: 'esquerda' | 'direita', id = 'c', aoLongo = 2): Component {
  const base = componenteBase(f, levelId, id);
  const paredeId = `w_${levelId}`;
  if (ehFamiliaPlaca(f)) {
    const ponto = { x: aoLongo, y: lado === 'esquerda' ? 2.3 : 1.7 };
    const pos = planejarPlacaNoPonto(s.project, levelId, f, base, ponto, {});
    expect(pos, `${f.id}: sem posição de placa`).not.toBeNull();
    const c: Component = {
      ...base,
      x: pos!.x, y: pos!.y, z: pos!.z, rotation: pos!.rotation,
      values: { L: pos!.L, A: pos!.A, hInst: pos!.hInstMm, montagem: pos!.montagem, conteudo: pos!.conteudo },
      ...(pos!.hospedeiro ? { hospedeiro: pos!.hospedeiro } : {}),
    };
    s.exec({ type: 'addComponent', component: c });
  } else if (f.id === ID_QUADRO_ELETRICO) {
    const plano = planejarQuadroNaParede(s.project, { paredeId, nivelId: levelId, posicaoAoLongo: aoLongo, lado, novoId: () => id });
    expect(plano.ok, plano.motivo).toBe(true);
    for (const cmd of comandosDoQuadro(plano)) s.exec(cmd);
  } else {
    const c: Component = {
      ...base,
      hospedeiro: { tipo: 'parede', id: paredeId, lado, aoLongo, profundidadeMm: 0 },
    };
    s.exec({ type: 'addComponent', component: c });
  }
  return s.project.elements[id] as Component;
}

function inserirTeto(s: ProjectStore, f: Familia, levelId: string): Component {
  const base = componenteBase(f, levelId);
  if (f.montagemTeto) {
    const c: Component = {
      ...base,
      x: 2, y: 3, z: 0,
      hospedeiro: { tipo: 'forro', id: `cf_${levelId}`, face: 'baixo', x: 2, y: 3, rotacao: 0, profundidadeMm: 0 },
    };
    s.exec({ type: 'addComponent', component: c });
  } else {
    s.exec({ type: 'addComponent', component: base });
  }
  return s.project.elements.c as Component;
}

function inserirLivre(s: ProjectStore, f: Familia, levelId: string, z: number): Component {
  const c = { ...componenteBase(f, levelId), x: 4, y: 3, z, rotation: 0 };
  s.exec({ type: 'addComponent', component: c });
  return s.project.elements.c as Component;
}

function anguloDiferente(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

interface Resultado { status: 'OK' | 'FALHA'; medido: string; motivos: string[] }

function checarLigacoes(res: ReturnType<typeof resolverComponente>, box: CaixaLocal): string[] {
  const falhas: string[] = [];
  const tol = 0.0015;
  for (const l of res.ligacoes ?? []) {
    const mag = Math.hypot(l.direcao[0], l.direcao[1], l.direcao[2]);
    if (!(Math.abs(mag - 1) < 1e-3)) falhas.push(`ligação ${l.id}: direção não unitária`);
    for (let i = 0; i < 3; i++) {
      if (l.posicao[i]! < box.min[i]! - tol || l.posicao[i]! > box.max[i]! + tol) {
        falhas.push(`ligação ${l.id}: fora da caixa (${(l.posicao[i]! * 1000).toFixed(1)} mm)`);
        break;
      }
    }
    const centro = [0, 1, 2].map((i) => (box.min[i]! + box.max[i]!) / 2);
    const proj = (l.posicao[0] - centro[0]!) * l.direcao[0] + (l.posicao[1] - centro[1]!) * l.direcao[1] + (l.posicao[2] - centro[2]!) * l.direcao[2];
    if (!(proj > 1e-9)) falhas.push(`ligação ${l.id}: não aponta para fora do volume`);
  }
  return falhas;
}

function checarSimbolo(res: ReturnType<typeof resolverComponente>, box: CaixaLocal, sobrepor = false): string[] {
  const s = caixaDosSimbolos(res);
  if (!s) return []; // eletrodutos e conexões não têm símbolo 2D de planta
  const oy = Math.min(s.maxY, box.max[1]) - Math.max(s.minY, box.min[1]);
  const ox = Math.min(s.maxX, box.max[0]) - Math.max(s.minX, box.min[0]);
  if (sobrepor) {
    // Sobrepor (junção elet-hosp): o símbolo acompanha o corpo do lado −Y, com a linha da face da parede em maxY; confere
    // que o símbolo cobre o corpo em x, fica do lado do corpo em y e a face do símbolo coincide com a face do corpo.
    const contato = Math.abs(s.maxY - box.max[1]);
    if (!(ox > 0) || !(oy > 0) || contato > 0.0015) return [`símbolo 2D fora do corpo 3D (sobreposição ${(ox * 1000).toFixed(1)} × ${(oy * 1000).toFixed(1)} mm, contato ${(contato * 1000).toFixed(1)} mm)`];
    return [];
  }
  if (!(ox > 0 && oy > 0)) return [`símbolo 2D fora do corpo 3D (sobreposição ${(ox * 1000).toFixed(1)} × ${(oy * 1000).toFixed(1)} mm)`];
  return [];
}

function baseEsperadaMm(res: ReturnType<typeof resolverComponente>): number {
  const env = res.env as Record<string, unknown>;
  for (const chave of ['hInst', 'hBase', 'hInf']) {
    const v = env[chave];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return 0;
}

function medirParede(s: ProjectStore, f: Familia, levelId: string, lado: 'esquerda' | 'direita', c: Component): Resultado {
  const r = resolverComponente(s.project, c);
  const box = caixaLocalDe(s.project, c);
  if (!box) return { status: 'FALHA', medido: 'sem caixa', motivos: ['sem caixa local'] };
  const motivos: string[] = [];
  if (r.erros.length > 0) motivos.push(`resolução: ${r.erros[0]!.mensagem}`);
  const h = c.hospedeiro;
  const prof = h?.tipo === 'parede' ? h.profundidadeMm : 0;
  const yFace = -prof / 1000;
  const gap = box.min[1] > yFace ? box.min[1] - yFace : box.max[1] < yFace ? yFace - box.max[1] : 0;
  const penetrou = Math.max(0, box.max[1] - yFace);
  const p = typeof r.env.P === 'number' ? r.env.P / 1000 : 0;
  if (gap > 0.001) motivos.push(`folga ${(gap * 1000).toFixed(1)} mm na face`);
  if (penetrou > Math.max(p, 0.0005) + 0.001) motivos.push(`penetra ${(penetrou * 1000).toFixed(1)} mm > P ${(p * 1000).toFixed(1)} mm`);
  const df = { x: lado === 'esquerda' ? 1 : -1, y: 0 };
  const rotEsperada = Math.atan2(-df.y, -df.x);
  if (anguloDiferente(c.rotation, rotEsperada) > 1e-4) motivos.push(`rotação ${c.rotation.toFixed(3)} ≠ ${rotEsperada.toFixed(3)}`);
  const elev = levelElevation(s.project, levelId);
  const baseMm = baseEsperadaMm(r);
  if (f.id === ID_QUADRO_ELETRICO) {
    const centro = elev + c.z + (box.min[2] + box.max[2]) / 2;
    if (Math.abs(centro - (elev + 1.5)) > 0.001) motivos.push(`centro do quadro ${((centro - elev) * 1000).toFixed(1)} mm ≠ 1500 mm`);
  } else {
    const desvioBase = c.z + box.min[2] - baseMm / 1000;
    // Tampa/guarnição maior que o corpo nominal (ex.: caixa de passagem, 2 mm além de A): sobreposição de geometria
    // registrada para elet-caixas; não é erro de âncora do modelo.
    const sobraDeTampa = desvioBase < 0 && desvioBase >= -0.003 && (f.corpos ?? []).some((corpo) => corpo.papel === 'tampa');
    if (Math.abs(desvioBase) > 0.001 && !sobraDeTampa) {
      motivos.push(`base ${((c.z + box.min[2]) * 1000).toFixed(1)} mm ≠ hInst ${baseMm} mm`);
    }
  }
  motivos.push(...checarLigacoes(r, box));
  motivos.push(...checarSimbolo(r, box, SOBREPOR_PAREDE.has(f.id)));
  const world = caixaDoComponente(s.project, c, r);
  if (world && h?.tipo === 'parede') {
    const parede = s.project.elements[h.id];
    if (parede?.kind === 'wall') {
      const xMin = Math.min(parede.a.x, parede.b.x);
      const xMax = Math.max(parede.a.x, parede.b.x);
      if (world.min[0] < xMin - 0.001 || world.max[0] > xMax + 0.001) motivos.push('corpo fora do trecho da parede');
    }
  }
  const contraFace = yFace;
  const dentro = Math.max(0, box.max[1] - contraFace);
  return {
    status: motivos.length === 0 ? 'OK' : 'FALHA',
    medido: `folga ${(gap * 1000).toFixed(1)} mm, penetra ${(dentro * 1000).toFixed(1)} mm, base ${((c.z + box.min[2]) * 1000).toFixed(0)} mm, rot ${c.rotation.toFixed(2)} rad`,
    motivos,
  };
}

function medirNivel(s: ProjectStore, f: Familia, levelId: string, situacao: 'piso' | 'teto', c: Component): Resultado {
  const r = resolverComponente(s.project, c);
  const box = caixaLocalDe(s.project, c);
  if (!box) return { status: 'FALHA', medido: 'sem caixa', motivos: ['sem caixa local'] };
  const motivos: string[] = [];
  if (r.erros.length > 0) motivos.push(`resolução: ${r.erros[0]!.mensagem}`);
  const elev = levelElevation(s.project, levelId);
  const baseMm = baseEsperadaMm(r);
  if (Math.abs(anguloDiferente(c.rotation, 0)) > 1e-4) motivos.push(`rotação ${c.rotation.toFixed(3)} ≠ 0`);
  let medido = '';
  if (situacao === 'piso') {
    const baseRel = elev + c.z + box.min[2];
    const topoRel = elev + c.z + box.max[2];
    if (EMBUTIDAS_NO_PISO.has(f.id)) {
      // Caixa de piso (hInst = 0): a tampa fica rente ao piso; o corpo desce abaixo da face.
      const esperado = elev + baseMm / 1000;
      if (Math.abs(topoRel - esperado) > 0.001) motivos.push(`topo ${((topoRel - elev) * 1000).toFixed(1)} mm ≠ ${baseMm} mm`);
      if (box.max[2] > 0.001) motivos.push('passa acima do piso');
    } else {
      const esperado = elev + baseMm / 1000;
      if (Math.abs(baseRel - esperado) > 0.001) motivos.push(`base ${((baseRel - elev) * 1000).toFixed(1)} mm ≠ ${baseMm} mm`);
      if (box.min[2] < -0.001) motivos.push('penetra o piso');
    }
    medido = `base ${((baseRel - elev) * 1000).toFixed(0)} mm, topo ${((topoRel - elev) * 1000).toFixed(0)} mm`;
  } else if (f.montagemTeto) {
    const forro = s.project.elements[`cf_${levelId}`];
    const cotaForro = forro?.kind === 'ceiling' ? elev + forro.heightOffset - ceilingTypeThickness(s.project.ceilingTypes[forro.typeId]!) : elev + 2.6;
    const topo = elev + c.z + box.max[2];
    const fundo = elev + c.z + box.min[2];
    if (f.montagemTeto.modo === 'embutida') {
      const esp = (f.montagemTeto.espessuraMm ?? 0) / 1000;
      const abaixo = cotaForro - fundo;
      if (abaixo < -0.001 || abaixo > esp + 0.001) motivos.push(`abaixo do forro ${(abaixo * 1000).toFixed(1)} mm (esperado ≤ ${(esp * 1000).toFixed(1)} mm)`);
      if (!(fundo - 0.001 <= cotaForro && topo >= cotaForro - 0.001)) motivos.push('não cruza a face do forro');
      medido = `forro ${((cotaForro - elev) * 1000).toFixed(1)} mm, abaixo ${(abaixo * 1000).toFixed(1)} mm, acima ${((topo - cotaForro) * 1000).toFixed(1)} mm`;
    } else {
      const gap = Math.abs(topo - cotaForro);
      // A caixa octogonal tem o topo nominal em A (coincide com o forro na cota de encaixe); os discos finos de knockout do
      // topo/base avançam 1 mm além da face (espessura do disco), então o envelope sólido mede A + 1 mm. A folga de até
      // 1,0 mm desse disco é aceita (tolerância ≤ 1,0 mm), sem mudar a geometria nem a cota de encaixe (z = pé-direito − A).
      if (gap > 0.001 + 1e-9) motivos.push(`folga ${(gap * 1000).toFixed(1)} mm no forro (topo ${((topo - elev) * 1000).toFixed(1)}, forro ${((cotaForro - elev) * 1000).toFixed(1)})`);
      medido = `folga ${(gap * 1000).toFixed(1)} mm no forro, base ${((fundo - elev) * 1000).toFixed(0)} mm`;
    }
  } else {
    // Peça de nível sem montagemTeto (luminária F6, detector, chuveiro, eletroduto): cota própria = hInst.
    const baseRel = box.min[2];
    if (Math.abs(baseRel - baseMm / 1000) > 0.001) motivos.push(`base ${(baseRel * 1000).toFixed(1)} mm ≠ hInst ${baseMm} mm`);
    const topo = elev + c.z + box.max[2];
    if (topo > elev + 3.0 + 0.001 && c.levelId === 'lv_0') motivos.push('topo acima do nível');
    medido = `base ${(baseRel * 1000).toFixed(0)} mm, topo ${((topo - elev) * 1000).toFixed(0)} mm`;
  }
  motivos.push(...checarLigacoes(r, box));
  motivos.push(...checarSimbolo(r, box));
  return { status: motivos.length === 0 ? 'OK' : 'FALHA', medido, motivos };
}

interface LinhaAuditoria { familia: string; situacao: string; status: 'OK' | 'FALHA' | 'N/A'; medido: string; motivos: string[] }

function auditar(): LinhaAuditoria[] {
  const linhas: LinhaAuditoria[] = [];
  const push = (familia: string, situacao: string, r: Resultado | { status: 'N/A'; medido: string; motivos?: string[] }): void => {
    linhas.push({ familia, situacao, status: r.status, medido: r.medido, motivos: r.motivos ?? [] });
  };
  for (const f of ALVO) {
    if (f.hospedagem === 'parede') {
      for (const lado of ['esquerda', 'direita'] as const) {
        const situacao = lado === 'esquerda' ? 'parede face interna' : 'parede face externa';
        for (const lv of NIVEIS) {
          const s = projetoCom(f);
          let c: Component;
          try { c = inserirParede(s, f, lv, lado); } catch (e) {
            if (lv === 'lv_0') push(f.id, situacao, { status: 'FALHA', medido: 'erro', motivos: [String(e)] });
            continue;
          }
          const r = medirParede(s, f, lv, lado, c);
          if (lv === 'lv_0') push(f.id, situacao, r);
          else if (r.motivos.length > 0) linhas.push({ familia: f.id, situacao: `${situacao} (lv_1)`, status: 'FALHA', medido: r.medido, motivos: r.motivos });
          if (lv === 'lv_0' && lado === 'esquerda' && r.status === 'OK') {
            // Vizinha a 3 m no mesmo trecho: os dois volumes não podem se sobrepor.
            const c2 = inserirParede(s, f, lv, lado, 'c2', 5);
            const a = caixaDoComponente(s.project, c, resolverComponente(s.project, c));
            const b = caixaDoComponente(s.project, c2, resolverComponente(s.project, c2));
            if (a && b) {
              const separados = a.max[0] <= b.min[0] + 1e-6 || b.max[0] <= a.min[0] + 1e-6
                || a.max[1] <= b.min[1] + 1e-6 || b.max[1] <= a.min[1] + 1e-6
                || a.max[2] <= b.min[2] + 1e-6 || b.max[2] <= a.min[2] + 1e-6;
              if (!separados) linhas.push({ familia: f.id, situacao: 'vizinha na parede', status: 'FALHA', medido: 'sobrepõe', motivos: ['volumes da peça e da vizinha se sobrepõem'] });
            }
          }
        }
      }
      if (!f.montagemTeto) {
        push(f.id, 'teto', { status: 'N/A', medido: 'peça de parede' });
        push(f.id, 'piso', { status: 'N/A', medido: 'peça de parede' });
      }
    }
    if (f.montagemTeto) {
      for (const lv of NIVEIS) {
        const s = projetoCom(f);
        let c: Component;
        try { c = inserirTeto(s, f, lv); } catch (e) {
          if (lv === 'lv_0') push(f.id, 'teto', { status: 'FALHA', medido: 'erro', motivos: [String(e)] });
          continue;
        }
        const r = medirNivel(s, f, lv, 'teto', c);
        if (f.hospedagem !== 'parede' && lv === 'lv_0') push(f.id, 'teto', r);
        else if (f.hospedagem === 'parede' && lv === 'lv_0') {
          if (r.status === 'FALHA') push(f.id, 'teto', r);
          else push(f.id, 'teto', { status: 'OK', medido: r.medido, motivos: [] });
        } else if (r.motivos.length > 0) linhas.push({ familia: f.id, situacao: 'teto (lv_1)', status: 'FALHA', medido: r.medido, motivos: r.motivos });
      }
      if (f.hospedagem !== 'parede') push(f.id, 'piso', { status: 'N/A', medido: 'peça de teto' });
      else push(f.id, 'piso', { status: 'N/A', medido: 'peça de parede/teto' });
    }
    if (f.hospedagem === 'nivel' && !f.montagemTeto) {
      const cat = f.categoria;
      if (PISO_IDS.has(f.id)) {
        for (const lv of NIVEIS) {
          const s = projetoCom(f);
          const c = inserirLivre(s, f, lv, 0);
          const r = medirNivel(s, f, lv, 'piso', c);
          if (lv === 'lv_0') push(f.id, 'piso', r);
          else if (r.motivos.length > 0) linhas.push({ familia: f.id, situacao: 'piso (lv_1)', status: 'FALHA', medido: r.medido, motivos: r.motivos });
        }
        push(f.id, 'teto', { status: 'N/A', medido: 'peça de piso' });
      } else if (cat === 'eletroduto') {
        // Condutores e calhas são livres no nível: confere que a translação para o piso e o teto não muda a pose relativa.
        for (const [situacao, z] of [['piso', 0], ['teto', 2.6]] as const) {
          const s = projetoCom(f);
          const c = inserirLivre(s, f, 'lv_0', z);
          const r = resolverComponente(s.project, c);
          const box = caixaLocalDe(s.project, c);
          const motivos = box ? checarSimbolo(r, box) : ['sem caixa'];
          push(f.id, situacao, { status: motivos.length === 0 && Math.abs(c.z - z) < 1e-9 ? 'OK' : 'FALHA', medido: `livre z=${z} m, base ${((c.z + (box?.min[2] ?? 0)) * 1000).toFixed(0)} mm`, motivos });
        }
      } else {
        // Luminárias F6, detectores e chuveiro: peças de teto com cota de instalação embutida no próprio corpo (hInst).
        for (const lv of NIVEIS) {
          const s = projetoCom(f);
          const c = inserirLivre(s, f, lv, 0);
          const r = medirNivel(s, f, lv, 'teto', c);
          if (lv === 'lv_0') push(f.id, 'teto', r);
          else if (r.motivos.length > 0) linhas.push({ familia: f.id, situacao: 'teto (lv_1)', status: 'FALHA', medido: r.medido, motivos: r.motivos });
        }
        push(f.id, 'piso', { status: 'N/A', medido: 'peça de teto' });
      }
    }
    push(f.id, 'parede inclinada/curva', { status: 'N/A', medido: 'não suportado (recusa)' });
  }
  return linhas;
}

describe('auditoria de posicionamento dos elementos elétricos e do preventivo', () => {
  it('cobre todas as famílias alvo e nenhuma situação auditada falha', () => {
    const ids = new Set(ALVO.map((f) => f.id));
    expect(ids.size).toBeGreaterThanOrEqual(80);
    for (const obrigatoria of ['fam_tomada_2p_t', 'fam_luminaria_plafon_redondo', ID_QUADRO_ELETRICO, 'fam_inc_extintor_pqs', 'fam_inc_detector_fumaca', 'fam_inc_placa_saida']) {
      expect(ids.has(obrigatoria), obrigatoria).toBe(true);
    }
    const linhas = auditar();
    const saida = process.env.AUDIT_ELET_JSON;
    if (saida) writeFileSync(saida, JSON.stringify(linhas, null, 2));
    const falhas = linhas.filter((l) => l.status === 'FALHA');
    // units-ok: relatório de auditoria (valores medidos em mm)
    console.log(`AUDITORIA linhas=${linhas.length} falhas=${falhas.length}`);
    for (const l of falhas) console.log(`FALHA ${l.familia} | ${l.situacao} | ${l.medido} | ${l.motivos.join('; ')}`);
    expect(falhas).toEqual([]);
  }, 120_000);

  it('paredes curvas e inclinadas são recusadas sem posição inválida', () => {
    for (const extra of [{ sag: 0.4 }, { tilt: 12 }]) {
      for (const f of [ALVO.find((x) => x.id === 'fam_tomada_2p_t')!, ALVO.find((x) => x.id === 'fam_inc_placa_saida')!]) {
        const s = new ProjectStore(createEmptyProject('auditoria-recusa'));
        s.exec({ type: 'upsertFamily', family: structuredClone(f) });
        s.exec({ type: 'addWall', wall: makeWall({ id: 'w', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, height: 2.8, ...extra }) });
        expect(localizarParedeNoPonto(s.project, 'lv_0', { x: 2, y: 2.2 })).toBeNull();
        const rascunho = componenteBase(f, 'lv_0', 'p');
        expect(planejarPlacaNoPonto(s.project, 'lv_0', f, rascunho, { x: 2, y: 2.2 })).toBeNull();
      }
    }
  });
});

type FaceEntrada = 'esquerda' | 'direita' | 'topo' | 'base' | 'fundo' | 'frente';
interface EntradaLiterais { id: string; face: FaceEntrada; posicaoMm: [number, number, number]; direcao: [number, number, number] }
const NORMAL_DA_FACE: Record<FaceEntrada, [number, number, number]> = {
  esquerda: [-1, 0, 0], direita: [1, 0, 0], topo: [0, 0, 1], base: [0, 0, -1], fundo: [0, 1, 0], frente: [0, -1, 0],
};

/*
 * Semelhança dimensional (docs/familias-parametricas/AUDITORIA-ELETRICA.md): medidas do modelo dentro de ±5 % da
 * referência escolhida (valores literais da ficha de referência, em mm) e cada entrada na face/posição descritas.
 * Itens com desvio de geometria ficam listados no relatório para as fichas de geometria, sem mudar o corpo aqui.
 */
const SEMELHANCA: ReadonlyArray<{ id: string; tipo: string; ref: { L: number; A: number; P: number }; entradas: readonly EntradaLiterais[] }> = [
  {
    id: 'fam_caixa_4x2', tipo: 'dn20', ref: { L: 101.6, A: 50.8, P: 50 },
    entradas: [
      { id: 'a', face: 'esquerda', posicaoMm: [0, 25, 325], direcao: [-1, 0, 0] },
      { id: 'b', face: 'direita', posicaoMm: [100, 25, 325], direcao: [1, 0, 0] },
      { id: 'c', face: 'topo', posicaoMm: [50, 25, 350], direcao: [0, 0, 1] },
      { id: 'd', face: 'base', posicaoMm: [50, 25, 300], direcao: [0, 0, -1] },
      { id: 'e', face: 'fundo', posicaoMm: [50, 50, 325], direcao: [0, 1, 0] },
    ],
  },
  {
    id: 'fam_caixa_4x4', tipo: 'dn20', ref: { L: 102, A: 102, P: 50 },
    entradas: [
      { id: 'a', face: 'esquerda', posicaoMm: [0, 25, 1150], direcao: [-1, 0, 0] },
      { id: 'b', face: 'direita', posicaoMm: [100, 25, 1150], direcao: [1, 0, 0] },
      { id: 'c', face: 'topo', posicaoMm: [50, 25, 1200], direcao: [0, 0, 1] },
      { id: 'd', face: 'base', posicaoMm: [50, 25, 1100], direcao: [0, 0, -1] },
      { id: 'e', face: 'fundo', posicaoMm: [50, 50, 1150], direcao: [0, 1, 0] },
    ],
  },
  {
    id: 'fam_caixa_octogonal', tipo: 'dn20', ref: { L: 102, A: 102, P: 50 },
    entradas: [
      { id: 'a', face: 'esquerda', posicaoMm: [0, 25, 50], direcao: [-1, 0, 0] },
      { id: 'b', face: 'direita', posicaoMm: [100, 25, 50], direcao: [1, 0, 0] },
      { id: 'c', face: 'topo', posicaoMm: [50, 25, 100], direcao: [0, 0, 1] },
      { id: 'd', face: 'base', posicaoMm: [50, 25, 0], direcao: [0, 0, -1] },
      { id: 'e', face: 'fundo', posicaoMm: [50, 50, 50], direcao: [0, 1, 0] },
    ],
  },
  {
    id: 'fam_caixa_passagem', tipo: 'dn25', ref: { L: 150, A: 150, P: 60 },
    entradas: [
      { id: 'a', face: 'esquerda', posicaoMm: [0, -30, 2075], direcao: [-1, 0, 0] },
      { id: 'b', face: 'direita', posicaoMm: [150, -30, 2075], direcao: [1, 0, 0] },
      { id: 'c', face: 'topo', posicaoMm: [75, -30, 2150], direcao: [0, 0, 1] },
      { id: 'd', face: 'base', posicaoMm: [75, -30, 2000], direcao: [0, 0, -1] },
      { id: 'e', face: 'fundo', posicaoMm: [75, 0, 2075], direcao: [0, 1, 0] },
    ],
  },
  {
    id: 'fam_inc_detector_fumaca', tipo: 'dn20', ref: { L: 98, A: 45, P: 98 },
    entradas: [
      { id: 'forca', face: 'topo', posicaoMm: [50, 50, 2645], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicaoMm: [50, 100, 2622.5], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esquerda', posicaoMm: [0, 50, 2622.5], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'direita', posicaoMm: [100, 50, 2622.5], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicaoMm: [50, 0, 2622.5], direcao: [0, -1, 0] },
    ],
  },
  {
    id: 'fam_inc_detector_temperatura', tipo: 'dn20', ref: { L: 98, A: 45, P: 98 },
    entradas: [
      { id: 'forca', face: 'topo', posicaoMm: [50, 50, 2645], direcao: [0, 0, 1] },
      { id: 'eletroduto', face: 'fundo', posicaoMm: [50, 100, 2622.5], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esquerda', posicaoMm: [0, 50, 2622.5], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'direita', posicaoMm: [100, 50, 2622.5], direcao: [1, 0, 0] },
      { id: 'eletroduto_frente', face: 'frente', posicaoMm: [50, 0, 2622.5], direcao: [0, -1, 0] },
    ],
  },
  {
    id: 'fam_inc_central_alarme', tipo: 'dn20', ref: { L: 300, A: 400, P: 100 },
    entradas: [
      { id: 'forca', face: 'fundo', posicaoMm: [150, 0, 1700], direcao: [0, 1, 0] },
      { id: 'eletroduto', face: 'fundo', posicaoMm: [150, 0, 1500], direcao: [0, 1, 0] },
      { id: 'eletroduto_esq', face: 'esquerda', posicaoMm: [0, -50, 1700], direcao: [-1, 0, 0] },
      { id: 'eletroduto_dir', face: 'direita', posicaoMm: [300, -50, 1700], direcao: [1, 0, 0] },
      { id: 'eletroduto_topo', face: 'topo', posicaoMm: [150, -50, 1900], direcao: [0, 0, 1] },
      { id: 'eletroduto_base', face: 'base', posicaoMm: [150, -50, 1500], direcao: [0, 0, -1] },
    ],
  },
];

describe('critério de semelhança: medidas ±5 % da referência e entradas na face descrita', () => {
  for (const caso of SEMELHANCA) {
    it(`${caso.id}: medidas e entradas conferem com a tabela item real × modelo`, () => {
      const f = ALVO.find((x) => x.id === caso.id)!;
      const p = createEmptyProject('semelhanca');
      p.componentFamilies = { [f.id]: structuredClone(f) };
      const c: Component = {
        id: 'c', kind: 'component', familyId: f.id, typeId: caso.tipo, levelId: 'lv_0', order: 1,
        x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: 'c',
      };
      const r = resolverComponente(p, c);
      const env = r.env as Record<string, unknown>;
      for (const chave of ['L', 'A', 'P'] as const) {
        const medido = env[chave];
        expect(typeof medido, `${caso.id}.${chave}`).toBe('number');
        expect(Math.abs((medido as number) - caso.ref[chave]) / caso.ref[chave], `${caso.id}.${chave}: ${medido} vs ${caso.ref[chave]}`).toBeLessThanOrEqual(0.05);
      }
      for (const e of caso.entradas) {
        const l = (r.ligacoes ?? []).find((q) => q.id === e.id);
        expect(l, `${caso.id}.${e.id}`).toBeDefined();
        for (let i = 0; i < 3; i++) expect(l!.posicao[i]! * 1000, `${caso.id}.${e.id} posição[${i}]`).toBeCloseTo(e.posicaoMm[i]!, 3);
        for (let i = 0; i < 3; i++) expect(l!.direcao[i]!, `${caso.id}.${e.id} direção[${i}]`).toBeCloseTo(e.direcao[i]!, 6);
        const n = NORMAL_DA_FACE[e.face];
        for (let i = 0; i < 3; i++) expect(l!.direcao[i]!, `${caso.id}.${e.id} face ${e.face}`).toBeCloseTo(n[i]!, 6);
      }
    });
  }
});
