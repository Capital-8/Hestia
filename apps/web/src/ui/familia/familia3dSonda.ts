import type { PecaResolvida } from '@hestia/engine';
import {
  definirFitaPreset,
  definirMaterialDaFace,
  fitaSeguePreset,
  definirMaterialDaFrente,
  definirMaterialDaPeca,
  definirTamponamentosCaixaria,
  definirTampoCaixaria,
  dividirVao,
  dividirVaoEmIguais,
  dividirVaoNaCota,
  encontrarVao,
  parteNaPosicao,
  preencherVao,
  resolverVaosCaixaria,
  type Familia,
} from '@hestia/model';
import type { CliqueFace3D, CliqueVao3D, SondaClique3D } from '@hestia/render';
import type { Dict } from '../../editor/i18n.ts';
import { usosDoMaterial } from './contaGotasFamilia.ts';
import { useAvisoDesfazer } from './familiaAvisoDesfazer.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { useFamilia } from './familiaStore.ts';
import { tratarCliqueFrente } from './frente3dClique.ts';
import { tratarCliquePortaGavetas } from './frente3dTipo.ts';
import { medidasParaGrade } from './frentesTela.ts';
import { aplicarDecisaoSelecao } from './selecaoAplicar.ts';
import { decidirSelecao } from './selecaoClique.ts';

/*
 * Tratadores de clique e sonda do visualizador 3D da família (`Familia3D.tsx`): clique em espaço, clique em face externa,
 * pintura/conta-gotas de material (E9), toggle de fita de borda (E9) e decisão de seleção por camada.
 */

function dividirNoClique(f: Familia, clique: CliqueVao3D, eixo: 'x' | 'z', env: Record<string, unknown>, recuo: number): string | null {
  const vao = resolverVaosCaixaria(f, env).find((v) => v.id === clique.vaoId);
  const esp = typeof env['esp'] === 'number' && Number.isFinite(env['esp']) && env['esp'] > 0 ? env['esp'] : 18;
  if (vao === undefined) return dividirVao(f, clique.vaoId, eixo, 'proporcional', clique.posicaoNormalizada, recuo);
  const idx = eixo === 'x' ? 0 : 2;
  const spanMm = Math.round((vao.max[idx]! - vao.min[idx]!) * 1e6) / 1e3;
  return dividirVaoNaCota(f, clique.vaoId, eixo, clique.medidaInicioMm, spanMm, esp, recuo);
}

export function tratarCliqueVao3D(clique: CliqueVao3D, env: Record<string, unknown>): void {
  const s = useFamilia.getState();
  const fam = s.familia();

  if (s.modo3d === 'selecionar') {
    if (fam.caixaria) s.set({ vaoSel: clique.vaoId });
    return;
  }
  if (s.modo3d === 'frente') {
    tratarCliqueFrente(clique, env);
    return;
  }
  if (s.modo3d === 'prateleira' || s.modo3d === 'divisoria') {
    const eixo = s.modo3d === 'divisoria' ? 'x' : 'z';
    if (s.partesDivisao >= 2) {
      executarPeca(`Dividir vão em ${s.partesDivisao} partes`, (f) =>
        dividirVaoEmIguais(f, clique.vaoId, eixo, s.partesDivisao, s.recuoFrentePadrao),
      );
    } else {
      const rotulo = s.modo3d === 'divisoria' ? 'Inserir divisória' : 'Inserir prateleira';
      executarPeca(rotulo, (f) => dividirNoClique(f, clique, eixo, env, s.recuoFrentePadrao));
    }
    return;
  }
  if (s.modo3d === 'porta' || s.modo3d === 'gavetas') {
    tratarCliquePortaGavetas(clique, env, s.modo3d);
    return;
  }
  if (s.modo3d === 'gaveta_interna') {
    const erro = executarPeca('Inserir gaveta interna no vão', (f) =>
      preencherVao(f, clique.vaoId, {
        tipo: 'gavetas',
        quantidade: s.qtdGavetas,
        montagem: 'embutida',
        interna: { recuo: s.recuoGavetaInterna, frenteBaixa: s.frenteInternaBaixa },
      }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }
  if (s.modo3d === 'cabideiro') {
    if (executarPeca('Inserir cabideiro no vão', (f) => preencherVao(f, clique.vaoId, { tipo: 'cabideiro' })) === null) s.set({ vaoSel: clique.vaoId });
    return;
  }
  if (s.modo3d === 'ripado') {
    const erro = executarPeca('Inserir ripado no vão', (f) =>
      preencherVao(f, clique.vaoId, { tipo: 'ripado', direcao: 'vertical', larguraRipa: 30, espacamento: 20 }),
    );
    if (erro === null) s.set({ vaoSel: clique.vaoId });
    return;
  }
  if (s.modo3d === 'sapateira') {
    if (executarPeca('Inserir sapateira no vão', (f) => preencherVao(f, clique.vaoId, { tipo: 'sapateira', quantidade: 3 })) === null) s.set({ vaoSel: clique.vaoId });
  }
}

export function tratarCliqueFace3D(clique: CliqueFace3D): void {
  const s = useFamilia.getState();

  if (s.modo3d === 'tampo') {
    executarPeca('Alternar tampo da caixaria', (f) => {
      if (f.caixaria?.tampo) return definirTampoCaixaria(f, null);
      return definirTampoCaixaria(f, {
        espessura: 25,
        avancoFrente: 20,
        avancoEsq: 0,
        avancoDir: 0,
        avancoFundo: 0,
      });
    });
    return;
  }
  if (s.modo3d === 'recorte') {
    executarPeca('Alternar recorte do tampo', (f) => {
      const tampo = f.caixaria?.tampo;
      if (!tampo) return 'Ative um tampo antes de inserir recorte';
      const proximo = { ...tampo };
      if (proximo.recorte) delete proximo.recorte;
      else proximo.recorte = { largura: 500, profundidade: 400 };
      return definirTampoCaixaria(f, proximo);
    });
    return;
  }
  if (s.modo3d === 'tamponamento') {
    const face = clique.face;
    if (face !== 'esquerda' && face !== 'direita' && face !== 'topo' && face !== 'base') return;
    executarPeca(`Alternar tamponamento (${face})`, (f) => {
      const atual = f.caixaria?.tamponamentos ?? {};
      const proximo = { ...atual, [face]: !atual[face] };
      const algum = Boolean(proximo.esquerda || proximo.direita || proximo.topo || proximo.base);
      return definirTamponamentosCaixaria(f, algum ? proximo : null);
    });
  }
}

export function tratarSonda3D(
  sonda: SondaClique3D,
  pecas: readonly PecaResolvida[],
  env: Record<string, unknown>,
  onSel: (id: string | null) => void,
  t: (k: keyof Dict, a?: Record<string, string | number>) => string,
): void {
  const st = useFamilia.getState();
  const fam = st.familia();
  const cx = fam.caixaria;
  const medidas = medidasParaGrade(env, fam.parametros ?? []);
  const peca = sonda.indicePeca === null ? undefined : pecas[sonda.indicePeca];

  if (st.modo3d === 'material_conta_gotas') {
    if (peca === undefined) return;
    const faceSonda = sonda.facePeca ?? null;
    const capturar = st.ferramentaMaterial === 'conta_gotas' || sonda.alt;
    if (capturar) {
      const daFace = faceSonda === null ? undefined : peca.faces?.[faceSonda]?.material;
      const mat = daFace ?? peca.material ?? 'comp_carvalho';
      const usos = usosDoMaterial(pecas, mat);
      st.set({ materialAtivo: mat, contaGotas: { materialId: mat, pecas: usos, clicada: { pecaId: peca.id, face: faceSonda } } });
      useAvisoDesfazer.getState().mostrar(t('fame_mat_capturado', { nome: mat }), () => {}, 2500);
      return;
    }
    if (st.materialNaFace && faceSonda !== null) {
      const face = faceSonda;
      executarPeca(t('fame_mat_face'), (f) => definirMaterialDaFace(f, peca.id, face, st.materialAtivo));
      return;
    }
    if ((peca.papel === 'porta' || peca.papel === 'frente_gaveta') && cx !== undefined && sonda.fachada !== null) {
      const parte = parteNaPosicao(cx, sonda.fachada.xMm, sonda.fachada.zMm, medidas);
      if (parte?.frente !== null && parte?.frente !== undefined) {
        const fid = parte.frente.id;
        executarPeca(t('fame_mat_frente'), (f) => definirMaterialDaFrente(f, fid, st.materialAtivo));
        return;
      }
    }
    // Pincel: pinta a face sob o cursor (0.2.9) ou, com "só na face" desligado, a peça inteira.
    executarPeca(t('fame_mat_peca'), (f) => definirMaterialDaPeca(f, peca.id, st.materialAtivo));
    return;
  }

  if (st.modo3d === 'fita_borda') {
    if (peca === undefined) return;
    // Padrão "só a frente" (na porta e no painel, a borda de cima): troca o mapa inteiro, então a peça fica com UM lado (nunca 3 ou 4 por acaso).
    const ligar = !fitaSeguePreset(peca, 'so_frente', st.fitaAtiva);
    executarPeca(t('fame_ferr_fita'), (f) => definirFitaPreset(f, peca.id, 'so_frente', ligar ? st.fitaAtiva : undefined));
    return;
  }

  const decisao = decidirSelecao({
    alvo: st.alvoSelecao,
    peca: peca === undefined ? null : { id: peca.id, papel: peca.papel, grupo: peca.grupo ?? undefined, distanciaM: sonda.distanciaPeca ?? 0 },
    espaco: sonda.espaco === null ? null : { vaoId: sonda.espaco.vaoId, distanciaM: sonda.espaco.distancia ?? 0 },
    fachada: sonda.fachada,
    alt: sonda.alt,
    vaoSelecionado: st.vaoSel,
    paiDoEspaco: (id) => (cx === undefined ? null : encontrarVao(cx.raiz, id)?.pai?.id ?? null),
    parteNoPonto: (x, z) => {
      if (cx === undefined) return null;
      const parte = parteNaPosicao(cx, x, z, medidas);
      return parte === null ? null : parte.parteId;
    },
  });
  aplicarDecisaoSelecao(
    { selecionarPeca: onSel, selecionarAninhado: st.selecionarAninhado, set: st.set },
    decisao,
    peca,
    sonda.somar,
    sonda.espaco?.vaoId ?? null,
  );

  // Guarda todas as peças sob o mesmo pixel (da mais próxima para a mais distante): Tab percorre a que está escondida.
  if (decisao.tipo !== 'peca') {
    st.set({ candidatosClique: [], indiceClique: 0 });
    return;
  }
  const indices = sonda.indicesPeca ?? (sonda.indicePeca === null ? [] : [sonda.indicePeca]);
  const candidatosClique = indices
    .map((i) => pecas[i])
    .filter((p): p is PecaResolvida => p !== undefined && p.deAninhado === null)
    .map((p) => p.id);
  st.set({ candidatosClique, indiceClique: 0 });
}
