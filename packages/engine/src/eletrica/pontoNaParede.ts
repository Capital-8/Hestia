import { familiaDaBiblioteca, isComponent, newId, notaDe, PARAM_ORIENTACAO_CAIXA, tamanhoCaixaEmbutida, type Command, type Component, type Familia, type Id, type Project } from '@hestia/model';
import { alturaDoCentro, hInstDoCentro, valorDaFamilia, type NivelAltura } from './alturasPontos.ts';
import { planejarReconexaoDosEletrodutos } from './eletrodutoFacil.ts';
import { aoLongoDaPeca, faceDaParede, poseNaFace, type FaceDaParede, type LadoDaParede } from './paredeEletrica.ts';

/*
 * Ponto elétrico na parede, dentro de uma caixa (ficha M51). `planejarPontoNaParede` é PURA: devolve o plano (famílias a gravar,
 * instâncias a criar, caixa 4x2 a trocar por 4x4) sem tocar o projeto; `comandosDoPlano` o transforma em comandos, que a interface
 * grava numa transação (um Ctrl+Z desfaz tudo). A caixa é física: o dispositivo recebe `caixaId`, e dispositivos de circuitos
 * diferentes podem dividir a mesma caixa. O programa só coloca o ponto que o usuário clicou: nada aqui escolhe posição.
 */

export const FAMILIA_CAIXA_4X2 = 'fam_caixa_4x2';
export const FAMILIA_CAIXA_4X4 = 'fam_caixa_4x4';

/** Folga (mm) da caixa em torno dos dispositivos que ela guarda. CONFERIR: valor típico de mercado (conferir). */
const FOLGA_CAIXA_MM = 20;
/** Passo (mm) entre dispositivos empilhados na mesma caixa (altura + 100 mm). CONFERIR: valor típico de mercado (conferir). */
const PASSO_EMPILHAR_MM = 100;

export interface OpcoesPontoNaParede {
  familiaId: Id;
  tipoId?: Id | null;
  paredeId: Id;
  /** Distância (m) do início `a` da parede até o centro do ponto, medida no eixo. */
  posicaoAoLongo: number;
  nivelId: Id;
  /** Falso (tecla Ctrl) nunca agrupa: sempre cria caixa nova. */
  agrupar: boolean;
  /** Face da parede onde o ponto entra (padrão: a da esquerda de a→b). */
  lado?: LadoDaParede;
  /** Altura da nota de projeto (padrão), de bancada ou alta. */
  nivelAltura?: NivelAltura;
  /** Ao entrar numa caixa existente: empilha acima (altura + 100 mm) em vez de pôr ao lado. */
  empilhar?: boolean;
  /** Cota (mm) do clique quando a vista a conhece (3D e elevação): também conta na distância até a caixa existente. */
  alturaCliqueMm?: number;
  /** Gerador de ids (testes); o padrão é `newId`. */
  novoId?: (prefixo: string) => Id;
  /**
   * Modo legado do M51/M55: caixa avulsa + peça separada (dois elementos ligados por `caixaId`). Ausente = tomada e
   * interruptor já vêm com a caixa (um elemento só, ficha elet-caixa-encaixe). Projetos antigos continuam abrindo.
   */
  separado?: boolean;
}

export interface PlanoPontoNaParede {
  ok: boolean;
  /** Motivo da recusa quando `ok` é falso. */
  motivo?: string;
  /** Avisos que não impedem o plano (caixa cheia, caixa com eletroduto mantida, etc.). */
  avisos: string[];
  /** Famílias que ainda não estão no projeto e precisam ser gravadas antes das instâncias. */
  familias: Familia[];
  /** Instâncias a criar, na ordem: caixa nova (se houver) e dispositivo. */
  criar: Component[];
  /** Alterações em instâncias existentes (caixa 4x2 trocada por 4x4 e redimensionada, e eletrodutos religados às portas novas). */
  trocar: { id: Id; patch: Partial<Omit<Component, 'id' | 'kind' | 'order'>> }[];
  dispositivoId?: Id;
  caixaId?: Id;
  /** Cota (mm) do centro do dispositivo. */
  alturaMm?: number;
  /** O dispositivo entrou numa caixa que já existia. */
  agrupou: boolean;
  /** A caixa 4x2 foi trocada por 4x4. */
  trocouCaixa: boolean;
}

const recusa = (motivo: string): PlanoPontoNaParede => ({ ok: false, motivo, avisos: [], familias: [], criar: [], trocar: [], agrupou: false, trocouCaixa: false });

function familiaDoProjeto(p: Project, id: Id): Familia | undefined {
  return p.componentFamilies?.[id] ?? familiaDaBiblioteca(id);
}

function limiteDaCaixa(p: Project, familiaId: Id): number {
  const v = notaDe(p, familiaId === FAMILIA_CAIXA_4X2 ? 'eletrica.maxDispositivosCaixa4x2' : 'eletrica.maxDispositivosCaixa4x4');
  return Number.isFinite(v) ? v : 1;
}

/** Um dispositivo já posto na parede: posição ao longo do eixo (m), cota do centro e tamanho (mm). */
interface Ocupante {
  id: Id;
  aoLongo: number;
  centroMm: number;
  L: number;
  A: number;
}

function ocupantesDaCaixa(p: Project, caixaId: Id, face: FaceDaParede): Ocupante[] {
  const out: Ocupante[] = [];
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || c.caixaId !== caixaId) continue;
    const f = p.componentFamilies?.[c.familyId];
    if (!f) continue;
    const L = valorDaFamilia(f, c.typeId, 'L', 80);
    const A = valorDaFamilia(f, c.typeId, 'A', 80);
    const aoLongo = aoLongoDaPeca(face, c, L);
    const hInst = typeof c.values?.hInst === 'number' ? c.values.hInst : valorDaFamilia(f, c.typeId, 'hInst', 300);
    out.push({ id: c.id, aoLongo: aoLongo ?? 0, centroMm: hInst + A / 2, L, A });
  }
  return out.sort((a, b) => a.aoLongo - b.aoLongo);
}

/** Caixa 4x2 ou 4x4 desta face mais perto do clique (distância até a borda), dentro do raio das notas; `null` se nenhuma. */
function caixaPerto(p: Project, face: FaceDaParede, aoLongo: number, alturaClique: number | undefined, raioMm: number): { caixa: Component; familia: Familia; aoLongo: number } | null {
  let melhor: { caixa: Component; familia: Familia; aoLongo: number; custo: number } | null = null;
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || (c.familyId !== FAMILIA_CAIXA_4X2 && c.familyId !== FAMILIA_CAIXA_4X4) || c.levelId !== face.parede.levelId) continue;
    const f = p.componentFamilies?.[c.familyId];
    if (!f) continue;
    const L = typeof c.values?.L === 'number' ? c.values.L : valorDaFamilia(f, c.typeId, 'L', 100);
    const A = typeof c.values?.A === 'number' ? c.values.A : valorDaFamilia(f, c.typeId, 'A', 50);
    const s = aoLongoDaPeca(face, c, L);
    if (s === null) continue;
    // Distância do clique à caixa (0 dentro dela): medida até a borda, porque a caixa cresce ao receber mais dispositivos.
    const dAlong = Math.max(0, Math.abs(s - aoLongo) * 1000 - L / 2);
    const hInstCaixa = typeof c.values?.hInst === 'number' ? c.values.hInst : valorDaFamilia(f, c.typeId, 'hInst', 300);
    const centroCaixaMm = c.z * 1000 + hInstCaixa + A / 2;
    const dAlt = alturaClique === undefined ? 0 : Math.max(0, Math.abs(centroCaixaMm - alturaClique) - A / 2);
    if (dAlong > raioMm || dAlt > raioMm) continue;
    const custo = Math.hypot(dAlong, dAlt);
    if (!melhor || custo < melhor.custo) melhor = { caixa: c, familia: f, aoLongo: s, custo };
  }
  return melhor ? { caixa: melhor.caixa, familia: melhor.familia, aoLongo: melhor.aoLongo } : null;
}

/** Valor texto/booleano/número de um parâmetro da família para o tipo (ou padrão). */
function valorDoParametro(f: Familia, tipoId: Id | null | undefined, id: string): unknown {
  const tipo = f.tipos.find((t) => t.id === (tipoId ?? f.tipoPadrao));
  return tipo?.valores[id] ?? f.parametros.find((x) => x.id === id)?.padrao;
}

/** Orientação declarada de um componente de parede (própria ou herdada da caixa vinculada). */
function orientacaoDoComponente(p: Project, c: Component, f: Familia): 'em_pe' | 'deitada' {
  const dono = c.caixaId !== undefined ? p.elements[c.caixaId] : undefined;
  if (isComponent(dono)) {
    const fd = p.componentFamilies?.[dono.familyId] ?? familiaDaBiblioteca(dono.familyId);
    if (fd && fd.parametros.some((q) => q.id === PARAM_ORIENTACAO_CAIXA)) {
      const v = dono.values?.[PARAM_ORIENTACAO_CAIXA] ?? valorDoParametro(fd, dono.typeId, PARAM_ORIENTACAO_CAIXA);
      if (v === 'deitada' || v === 'em_pe') return v;
    }
  }
  const v = c.values?.[PARAM_ORIENTACAO_CAIXA] ?? valorDoParametro(f, c.typeId, PARAM_ORIENTACAO_CAIXA);
  return v === 'deitada' ? 'deitada' : 'em_pe';
}

interface CaixaCompativelPerto { caixa: Component; aoLongo: number; centroMm: number; orientacao: 'em_pe' | 'deitada' }

/** Caixa avulsa compatível mais perto do ponto na mesma face (para a peça nascer encaixada nela). */
function caixaCompativelPerto(p: Project, face: FaceDaParede, aoLongo: number, centroMm: number, tamanho: '4x2' | '4x4', raioMm: number): CaixaCompativelPerto | null {
  const familiaId = tamanho === '4x2' ? FAMILIA_CAIXA_4X2 : FAMILIA_CAIXA_4X4;
  let melhor: (CaixaCompativelPerto & { custo: number }) | null = null;
  for (const c of Object.values(p.elements)) {
    if (!isComponent(c) || (c.familyId !== FAMILIA_CAIXA_4X2 && c.familyId !== FAMILIA_CAIXA_4X4) || c.levelId !== face.parede.levelId) continue;
    const f = p.componentFamilies?.[c.familyId];
    if (!f) continue;
    const L = valorDaFamilia(f, c.typeId, 'L', 100);
    const A = valorDaFamilia(f, c.typeId, 'A', 100);
    const s = aoLongoDaPeca(face, c, L);
    if (s === null) continue;
    const hInst = typeof c.values?.hInst === 'number' ? c.values.hInst : valorDaFamilia(f, c.typeId, 'hInst', 300);
    const centroCaixa = c.z * 1000 + hInst + A / 2;
    const dAlong = Math.abs(s - aoLongo) * 1000;
    const dAlt = Math.abs(centroCaixa - centroMm);
    if (dAlong > raioMm || dAlt > raioMm) continue;
    const custo = Math.hypot(dAlong, dAlt) + (c.familyId === familiaId ? 0 : 25);
    if (!melhor || custo < melhor.custo) melhor = { caixa: c, aoLongo: s, centroMm: centroCaixa, orientacao: orientacaoDoComponente(p, c, f), custo };
  }
  return melhor ? { caixa: melhor.caixa, aoLongo: melhor.aoLongo, centroMm: melhor.centroMm, orientacao: melhor.orientacao } : null;
}

/**
 * Tomada/interruptor JÁ VEM com a caixa (ficha elet-caixa-encaixe): um elemento só (família com `caixaEmbutida`), com a
 * geometria da caixa embutida e as mesmas entradas de eletroduto. Se houver uma caixa avulsa compatível na mesma face,
 * a peça nasce encaixada nela (mesmo centro, altura, parede, face e orientação). Sem caixa por perto, nasce com a própria
 * caixa na altura da peça. Devolve o mesmo plano puro consumido por `comandosDoPlano`.
 */
function planejarPontoComCaixaEmbutida(p: Project, o: OpcoesPontoNaParede, familia: Familia, face: FaceDaParede): PlanoPontoNaParede {
  const tipoId = o.tipoId ?? null;
  const L = valorDaFamilia(familia, tipoId, 'L', 80);
  const A = valorDaFamilia(familia, tipoId, 'A', 80);
  const novoId = o.novoId ?? newId;
  const centroBase = alturaDoCentro(p, familia, tipoId, o.nivelAltura ?? 'padrao');
  const avisos: string[] = [];
  const raio = notaDe(p, 'eletrica.raioAgruparNaCaixa');
  const tamanho = tamanhoCaixaEmbutida(familia, L) ?? '4x2';
  const existente = o.agrupar && Number.isFinite(raio) ? caixaCompativelPerto(p, face, o.posicaoAoLongo, centroBase, tamanho, raio) : null;
  const aoLongo = existente ? existente.aoLongo : o.posicaoAoLongo;
  const centroMm = existente ? existente.centroMm : centroBase;
  const orientacao: 'em_pe' | 'deitada' = existente
    ? existente.orientacao
    : valorDoParametro(familia, tipoId, PARAM_ORIENTACAO_CAIXA) === 'deitada' ? 'deitada' : 'em_pe';
  const familiaCaixaId = tamanho === '4x2' ? FAMILIA_CAIXA_4X2 : FAMILIA_CAIXA_4X4;
  const familiaCaixa = familiaDoProjeto(p, familiaCaixaId);
  const valores: Record<string, number | string | boolean> = { hInst: hInstDoCentro(centroMm, A) };
  if (orientacao === 'deitada') valores[PARAM_ORIENTACAO_CAIXA] = 'deitada';
  const id = novoId('cm');
  const componente: Component = {
    id,
    kind: 'component',
    familyId: familia.id,
    typeId: tipoId,
    levelId: o.nivelId,
    order: 0,
    ...poseNaFace(face, aoLongo, L),
    z: 0,
    mirrored: false,
    values: valores,
    mark: '',
    hospedeiro: { tipo: 'parede', id: o.paredeId, lado: face.lado, aoLongo, profundidadeMm: 0 },
    caixaEmbutida: true,
    ...(existente ? { caixaId: existente.caixa.id } : {}),
  };
  const familias: Familia[] = [familia, ...(familiaCaixa ? [familiaCaixa] : [])].filter(
    (f, i, todas) => p.componentFamilies?.[f.id] === undefined && todas.findIndex((x) => x.id === f.id) === i,
  );
  return {
    ok: true,
    avisos,
    familias: structuredClone(familias),
    criar: [componente],
    trocar: [],
    dispositivoId: id,
    ...(existente ? { caixaId: existente.caixa.id } : {}),
    alturaMm: centroMm,
    agrupou: existente !== null,
    trocouCaixa: false,
  };
}

/** Planeja o ponto elétrico na parede: tomada/interruptor com caixa embutida (um elemento) ou modo separado legado. */
export function planejarPontoNaParede(p: Project, o: OpcoesPontoNaParede): PlanoPontoNaParede {
  const familia = familiaDoProjeto(p, o.familiaId);
  if (!familia || o.separado === true || familia.caixaEmbutida === undefined) return planejarPontoNaParedeSeparado(p, o);
  // Mesma validação de parede/lado/posição do planejador legado.
  const rf = faceDaParede(p, o.paredeId, o.nivelId, o.lado ?? 'esquerda');
  if (!rf.ok) return recusa(rf.motivo);
  const face = rf.face;
  if (!Number.isFinite(o.posicaoAoLongo) || o.posicaoAoLongo < 0 || o.posicaoAoLongo > face.comprimento) return recusa('A posição está fora da parede.');
  if (familia.hospedagem !== 'parede') return recusa('Este ponto elétrico não é de parede.');
  return planejarPontoComCaixaEmbutida(p, o, familia, face);
}

/**
 * Planeja a colocação de UM dispositivo na parede. Nunca lança e nunca altera `p`. Parede curva ou inclinada, posição fora da parede
 * ou família ausente recusam com o motivo (`ok` falso). Com `agrupar` e uma caixa a até `eletrica.raioAgruparNaCaixa` do clique na
 * mesma face, com vaga, o dispositivo entra nela; a 4x2 vira 4x4 ao passar de 1 para 2 dispositivos e os eletrodutos ligados são
 * religados às portas novas na MESMA transação (se algum não tiver como acompanhar, a caixa é mantida e o plano avisa). Sem vaga,
 * entra caixa nova.
 */
function planejarPontoNaParedeSeparado(p: Project, o: OpcoesPontoNaParede): PlanoPontoNaParede {
  const rf = faceDaParede(p, o.paredeId, o.nivelId, o.lado ?? 'esquerda');
  if (!rf.ok) return recusa(rf.motivo);
  const face = rf.face;
  if (!Number.isFinite(o.posicaoAoLongo) || o.posicaoAoLongo < 0 || o.posicaoAoLongo > face.comprimento) return recusa('A posição está fora da parede.');
  const familia = familiaDoProjeto(p, o.familiaId);
  if (!familia) return recusa(`Família não encontrada: ${o.familiaId}.`);
  if (familia.hospedagem !== 'parede') return recusa('Este ponto elétrico não é de parede.');
  const fam2 = familiaDoProjeto(p, FAMILIA_CAIXA_4X2);
  const fam4 = familiaDoProjeto(p, FAMILIA_CAIXA_4X4);
  if (!fam2 || !fam4) return recusa('As caixas 4x2 e 4x4 não estão na biblioteca.');

  const novoId = o.novoId ?? newId;
  const tipoId = o.tipoId ?? null;
  const L = valorDaFamilia(familia, tipoId, 'L', 80);
  const A = valorDaFamilia(familia, tipoId, 'A', 80);
  const avisos: string[] = [];
  const raio = notaDe(p, 'eletrica.raioAgruparNaCaixa');
  const existente = o.agrupar && Number.isFinite(raio) ? caixaPerto(p, face, o.posicaoAoLongo, o.alturaCliqueMm, raio) : null;
  const orientacaoPeca: 'em_pe' | 'deitada' = existente
    ? orientacaoDoComponente(p, existente.caixa, existente.familia)
    : valorDoParametro(familia, tipoId, PARAM_ORIENTACAO_CAIXA) === 'deitada' ? 'deitada' : 'em_pe';
  const comOrientacao = (values: Component['values']): Component['values'] => (orientacaoPeca === 'deitada' ? { ...(values ?? {}), [PARAM_ORIENTACAO_CAIXA]: 'deitada' } : values);

  let caixaId: Id;
  let aoLongo = o.posicaoAoLongo;
  let centroMm = alturaDoCentro(p, familia, tipoId, o.nivelAltura ?? 'padrao');
  const criar: Component[] = [];
  const trocar: PlanoPontoNaParede['trocar'] = [];
  let agrupou = false;
  let trocouCaixa = false;
  let caixaFamilia = fam2;
  let caixaVai: { aoLongo: number; centroMm: number; L: number; A: number } | null = null;
  const patchesDosEletrodutos: PlanoPontoNaParede['trocar'] = [];

  const base = (id: Id, familyId: Id, typeId: Id | null, pose: { x: number; y: number; rotation: number }, z: number, values?: Component['values']): Component => ({
    id, kind: 'component', familyId, typeId, levelId: o.nivelId, order: 0, x: pose.x, y: pose.y, z, rotation: pose.rotation, mirrored: false, mark: '', ...(values ? { values } : {}),
  });

  // Caixa com vaga? Senão cria caixa nova.
  let aproveita = existente;
  if (aproveita) {
    const ocupantes = ocupantesDaCaixa(p, aproveita.caixa.id, face);
    const quer = ocupantes.length + 1;
    const ehQuatroPorDois = aproveita.caixa.familyId === FAMILIA_CAIXA_4X2;
    const trocaria = ehQuatroPorDois && quer >= 2;
    const limite = trocaria ? limiteDaCaixa(p, FAMILIA_CAIXA_4X4) : limiteDaCaixa(p, aproveita.caixa.familyId);
    if (quer > limite) {
      avisos.push(`A caixa já tem ${ocupantes.length} dispositivo(s) (limite ${limite}): entrou numa caixa nova.`);
      aproveita = null;
    } else {
      agrupou = true;
      caixaId = aproveita.caixa.id;
      // Mesma altura da caixa: o centro do primeiro dispositivo dela (ou o da própria caixa quando está vazia).
      const ref = ocupantes[0];
      const Acaixa = typeof aproveita.caixa.values?.A === 'number' ? aproveita.caixa.values.A : valorDaFamilia(aproveita.familia, aproveita.caixa.typeId, 'A', 50);
      const hInstCaixa = typeof aproveita.caixa.values?.hInst === 'number' ? aproveita.caixa.values.hInst : valorDaFamilia(aproveita.familia, aproveita.caixa.typeId, 'hInst', 300);
      centroMm = ref ? ref.centroMm : aproveita.caixa.z * 1000 + hInstCaixa + Acaixa / 2;
      if (o.empilhar && ocupantes.length > 0) {
        aoLongo = ref?.aoLongo ?? aoLongo;
        centroMm = Math.max(...ocupantes.map((x) => x.centroMm)) + PASSO_EMPILHAR_MM;
      } else if (ocupantes.length === 0) {
        aoLongo = aproveita.aoLongo;
      } else {
        const ultimo = ocupantes[ocupantes.length - 1]!;
        aoLongo = ultimo.aoLongo + (ultimo.L / 2 + L / 2) / 1000;
      }
      if (aoLongo > face.comprimento) {
        avisos.push('Não há espaço ao lado na parede: o ponto entrou numa caixa nova.');
        agrupou = false;
        aproveita = null;
        aoLongo = o.posicaoAoLongo;
        centroMm = alturaDoCentro(p, familia, tipoId, o.nivelAltura ?? 'padrao');
      } else if (trocaria || !ehQuatroPorDois) {
        // Troca 4x2 → 4x4 ou crescimento da 4x4: os eletrodutos ligados vão para as portas novas (fichas M51/M55).
        const familiaVai = trocaria ? fam4 : aproveita.familia;
        const vai = envolvente([...ocupantes, { id: '', aoLongo, centroMm, L, A }], familiaVai, aproveita.caixa.typeId);
        const casa = familiaVai.tipos.some((t) => t.id === aproveita!.caixa.typeId);
        const patch: Partial<Omit<Component, 'id' | 'kind' | 'order'>> = {
          familyId: familiaVai.id,
          typeId: casa ? aproveita.caixa.typeId : null,
          ...poseNaFace(face, vai.aoLongo, vai.L),
          z: 0,
          values: { ...(aproveita.caixa.values ?? {}), L: vai.L, A: vai.A, hInst: hInstDoCentro(vai.centroMm, vai.A) },
        };
        const reconexao = planejarReconexaoDosEletrodutos(p, { atual: aproveita.caixa, nova: { ...aproveita.caixa, ...patch }, familia: familiaVai });
        if (reconexao.ok) {
          caixaFamilia = familiaVai;
          caixaVai = vai;
          if (trocaria) trocouCaixa = true;
          patchesDosEletrodutos.push(...reconexao.patches);
        } else {
          const motivo = reconexao.motivo ?? 'não foi possível religar o eletroduto.';
          if (trocaria) {
            const limite4x2 = limiteDaCaixa(p, FAMILIA_CAIXA_4X2);
            avisos.push(`A caixa 4x2 tem eletroduto ligado e foi mantida (não foi trocada por 4x4): ${motivo}`);
            if (quer > limite4x2) {
              avisos.push(`A caixa já tem ${ocupantes.length} dispositivo(s) (limite ${limite4x2}): entrou numa caixa nova.`);
              agrupou = false;
              aoLongo = o.posicaoAoLongo;
              centroMm = alturaDoCentro(p, familia, tipoId, o.nivelAltura ?? 'padrao');
            }
          } else {
            avisos.push(`A caixa tem eletroduto ligado e foi mantida no tamanho atual: ${motivo}`);
          }
        }
      }
    }
  }
  if (!agrupou) {
    caixaId = novoId('cm');
    const L2 = valorDaFamilia(fam2, null, 'L', 100);
    const A2 = valorDaFamilia(fam2, null, 'A', 50);
    const caixa = base(caixaId, fam2.id, null, poseNaFace(face, aoLongo, L2), 0, comOrientacao({ hInst: hInstDoCentro(centroMm, A2) }));
    caixa.hospedeiro = { tipo: 'parede', id: o.paredeId, lado: face.lado, aoLongo, profundidadeMm: 0 };
    criar.push(caixa);
  } else {
    caixaId = aproveita!.caixa.id;
    if (caixaVai) {
      const casa = caixaFamilia.tipos.some((t) => t.id === aproveita!.caixa.typeId);
      trocar.push({
        id: caixaId,
        patch: {
          familyId: caixaFamilia.id,
          typeId: casa ? aproveita!.caixa.typeId : null,
          ...poseNaFace(face, caixaVai.aoLongo, caixaVai.L),
          z: 0,
          values: { ...(aproveita!.caixa.values ?? {}), L: caixaVai.L, A: caixaVai.A, hInst: hInstDoCentro(caixaVai.centroMm, caixaVai.A) },
          // A caixa cresceu na parede: o vínculo acompanha a posição nova (0.2.9).
          hospedeiro: { tipo: 'parede', id: o.paredeId, lado: face.lado, aoLongo: caixaVai.aoLongo, profundidadeMm: 0 },
        },
      });
      trocar.push(...patchesDosEletrodutos);
    } else if (!aproveita!.caixa.hospedeiro) {
      // Caixa de projeto antigo (sem vínculo): passa a acompanhar a parede em que está, sem mudar de lugar agora.
      trocar.push({
        id: caixaId,
        patch: { hospedeiro: { tipo: 'parede', id: o.paredeId, lado: face.lado, aoLongo: aproveita!.aoLongo, profundidadeMm: 0 } },
      });
    }
  }

  const dispositivoId = novoId('cm');
  const dispositivo = base(dispositivoId, familia.id, tipoId, poseNaFace(face, aoLongo, L), 0, comOrientacao({ hInst: hInstDoCentro(centroMm, A) }));
  // A peça e a caixa ficam hospedadas na parede (0.2.9): a pose passa a vir do vínculo, e ambas acompanham o hospedeiro.
  dispositivo.hospedeiro = { tipo: 'parede', id: o.paredeId, lado: face.lado, aoLongo, profundidadeMm: 0 };
  criar.push(dispositivo);

  const familias = [familia, ...(criar.some((c) => c.familyId === fam2.id) ? [fam2] : []), ...(trocouCaixa ? [fam4] : [])].filter((f, i, todas) => p.componentFamilies?.[f.id] === undefined && todas.findIndex((x) => x.id === f.id) === i);
  return { ok: true, avisos, familias: structuredClone(familias), criar, trocar, dispositivoId, caixaId, alturaMm: centroMm, agrupou, trocouCaixa };
}

/** Posição, largura e altura (mm) da caixa que envolve os dispositivos, com a folga; nunca menor que o tamanho da família. */
function envolvente(todos: { aoLongo: number; centroMm: number; L: number; A: number }[], familia: Familia, tipoId: Id | null): { aoLongo: number; centroMm: number; L: number; A: number } {
  const esq = Math.min(...todos.map((d) => d.aoLongo * 1000 - d.L / 2));
  const dir = Math.max(...todos.map((d) => d.aoLongo * 1000 + d.L / 2));
  const baixo = Math.min(...todos.map((d) => d.centroMm - d.A / 2));
  const cima = Math.max(...todos.map((d) => d.centroMm + d.A / 2));
  return {
    aoLongo: (esq + dir) / 2000,
    centroMm: (baixo + cima) / 2,
    L: Math.max(valorDaFamilia(familia, tipoId, 'L', 100), Math.round(dir - esq + FOLGA_CAIXA_MM)),
    A: Math.max(valorDaFamilia(familia, tipoId, 'A', 100), Math.round(cima - baixo + FOLGA_CAIXA_MM)),
  };
}

/** Comandos do plano, na ordem que o modelo aceita: famílias, caixa nova, troca da caixa, dispositivo e o vínculo dispositivo → caixa. */
export function comandosDoPlano(plano: PlanoPontoNaParede): Command[] {
  if (!plano.ok) return [];
  const cmds: Command[] = plano.familias.map((family): Command => ({ type: 'upsertFamily', family }));
  for (const c of plano.criar) {
    const { order: _ordem, ...component } = c;
    void _ordem;
    cmds.push({ type: 'addComponent', component });
  }
  for (const t of plano.trocar) cmds.push({ type: 'updateComponent', id: t.id, patch: t.patch });
  if (plano.dispositivoId !== undefined && plano.caixaId !== undefined) cmds.push({ type: 'setCaixaDoDispositivo', dispositivoId: plano.dispositivoId, caixaId: plano.caixaId });
  return cmds;
}
