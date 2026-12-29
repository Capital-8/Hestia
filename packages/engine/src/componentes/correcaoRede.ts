import { consultarCircuitos, type Command, type Component, type Project } from '@hestia/model';
import { corrigirAberta, corrigirAfastada, corrigirColadas } from './correcaoRedeGeometria.ts';
import { comPlano, componenteDe, conferirCorrecao, semCorrecao, type ResultadoCorrecao } from './correcaoRedeTipos.ts';
import { conexaoColada, LIMITES_DECLIVIDADE, type Diagnostico } from './diagnosticoRede.ts';
import { trechoDeTubo } from './orientarSegmento.ts';
import { lerTuboMov, portasNoMundo, type V3 } from './movimentoLigadoRede.ts';
import { nomeDoComponente } from './movimentoLigadoValida.ts';
import { dnDaInstancia } from './trocaBitolaGeometria.ts';
import { planejarTrocaDeBitola } from './trocaBitola.ts';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

export { conferirCorrecao, type PlanoCorrecao, type ResultadoCorrecao } from './correcaoRedeTipos.ts';

/*
 * Correção guiada dos avisos da Verificar rede (fase 4, ficha F10; no Revit, os Warnings com correção). `planejarCorrecao` é PURA: lê o
 * projeto e o aviso e devolve o plano de comandos (um passo de desfazer) com a descrição legível, ou o motivo de não haver correção
 * automática segura. Não inventa peça nem valor de catálogo: tubo curto, tampão, redução e limite de declividade vêm do tipo.
 * Cada plano já foi conferido num projeto descartável (o aviso some e nenhum defeito de conexão novo aparece).
 */

const mm = (m: number): string => String(Math.round(m * 10000) / 10).replace('.', ','); // units-ok: texto em mm do plano

/** Afastada e incompatível do MESMO par que está colado têm a mesma causa (falta o tubo curto): a correção é a das conexões coladas. */
function causaColada(p: Project, d: Diagnostico): ResultadoCorrecao | null {
  const a = componenteDe(p, d.elementId);
  const b = componenteDe(p, d.outroId);
  const gap = a && b ? conexaoColada(a, b) : null;
  if (!a || !b || gap === null) return null;
  const r = corrigirColadas(p, { codigo: 'conexoes_coladas', elementId: d.elementId, ligacaoId: d.ligacaoId ?? '', outroId: d.outroId ?? '', valor: gap }, d);
  return r.ok ? r : null;
}

/** Incompatível: bitola do tubo trocada para a do par (com redução, pela troca de bitola); outro motivo ou sem troca: desfaz a ligação. */
function corrigirIncompativel(p: Project, d: Diagnostico): ResultadoCorrecao {
  const a = componenteDe(p, d.elementId);
  const b = componenteDe(p, d.outroId);
  const la = d.ligacaoId ?? '';
  if (!a || !b || la === '') return semCorrecao('A conexão não pôde ser lida.');
  if (d.motivo === 'bitolas diferentes') {
    for (const [tubo, outro] of [[a, b], [b, a]] as const) {
      const dn = dnDaInstancia(p, outro);
      if (dn === null || dnDaInstancia(p, tubo) === dn || tipoDaFamiliaDeTubo(tubo.familyId) === undefined) continue;
      const plano = planejarTrocaDeBitola(p, tubo.id, dn);
      if (plano.ok && conferirCorrecao(p, plano.comandos, d) === null) return comPlano(`Trocar a bitola de ${nomeDoComponente(p, tubo)} para DN ${dn}`, plano.comandos, plano.alertas.map((x) => x.motivo));
    }
  }
  const comandos: Command[] = [{ type: 'disconnectComponents', a: a.id, ligacaoA: la }];
  if (conferirCorrecao(p, comandos, d) !== null) return semCorrecao('Não há troca de bitola nem redução do tipo que ligue as duas peças.');
  return comPlano(`Desfazer a ligação entre ${nomeDoComponente(p, a)} e ${nomeDoComponente(p, b)}`, comandos, [`Ligação incompatível desfeita (${d.motivo ?? 'incompatível'}): as duas pontas ficam abertas.`], false);
}

/** Declividade fora da faixa: leva a ponta SOLTA do tubo ao limite mais próximo do tipo; com as duas pontas ligadas, não mexe. */
function corrigirInclinacao(p: Project, d: Diagnostico): ResultadoCorrecao {
  const c = componenteDe(p, d.elementId);
  const t = c ? lerTuboMov(p, c) : null;
  const ligs = c ? portasNoMundo(p, c) : [];
  const dominio = ligs[0]?.dominio;
  const limite = dominio ? LIMITES_DECLIVIDADE[dominio] : undefined;
  if (!c || !t || !limite || d.valor === undefined) return semCorrecao('Só um tubo tem declividade ajustável automaticamente.');
  const livre = [t.idA, t.idB].filter((id) => c.ligacoes?.[id] === undefined);
  const fim = livre[0] === t.idA ? 'a' : 'b';
  if (livre.length === 0) return semCorrecao('As duas pontas do tubo estão ligadas: mover as peças vizinhas é decisão do projeto.');
  const alvoPct = d.valor < limite.minPercentual ? limite.minPercentual : limite.maxPercentual;
  const dh = Math.hypot(t.b.posicaoMundo[0] - t.a.posicaoMundo[0], t.b.posicaoMundo[1] - t.a.posicaoMundo[1]);
  const fixa = fim === 'a' ? t.b : t.a;
  const movel = fim === 'a' ? t.a : t.b;
  const sinal = movel.posicaoMundo[2] === fixa.posicaoMundo[2] ? (fim === 'b' ? -1 : 1) : Math.sign(movel.posicaoMundo[2] - fixa.posicaoMundo[2]);
  // Margem de 1e-6 relativo: o limite exato cairia fora da faixa por arredondamento de ponto flutuante.
  const exato = alvoPct * (d.valor < limite.minPercentual ? 1 + 1e-6 : 1 - 1e-6);
  const pt: V3 = [movel.posicaoMundo[0], movel.posicaoMundo[1], fixa.posicaoMundo[2] + sinal * (exato / 100) * dh];
  const novo = trechoDeTubo(fim === 'a' ? pt : t.a.posicaoMundo, fim === 'a' ? t.b.posicaoMundo : pt, { id: c.familyId }, t.dn, { id: c.id, levelId: c.levelId, giroAtual: c.inclinacao?.[1] });
  if (!novo) return semCorrecao('O desnível pedido não cabe nas pontas do trecho.');
  const comandos: Command[] = [{ type: 'updateComponent', id: c.id, patch: { x: novo.x, y: novo.y, z: novo.z, rotation: novo.rotation, inclinacao: novo.inclinacao, values: { ...(c.values ?? {}), ...(novo.values?.L === undefined ? {} : { L: novo.values.L }) } } }];
  if (conferirCorrecao(p, comandos, d) !== null) return semCorrecao('O desnível pedido não cabe nas pontas do trecho.');
  const atual = String(Math.round(d.valor * 10) / 10).replace('.', ','); // units-ok: declividade em % por contrato do diagnóstico
  return comPlano(`Ajustar a declividade de ${nomeDoComponente(p, c)} de ${atual} % para ${alvoPct} %`, comandos); // units-ok: declividade em % por contrato do diagnóstico
}

/** Circuito sem quadro: atribui ao único quadro do projeto; com zero ou vários, a escolha é do usuário. */
function corrigirCircuitoSemQuadro(p: Project, d: Diagnostico): ResultadoCorrecao {
  const quadros = consultarCircuitos(p).quadros;
  const q = quadros[0];
  if (!d.circuitoId) return semCorrecao('O circuito não foi identificado.');
  if (quadros.length === 0 || !q) return semCorrecao('O projeto não tem quadro: insira um quadro de distribuição.');
  if (quadros.length > 1) return semCorrecao(`Há ${quadros.length} quadros (${quadros.map((x) => x.nome).join(', ')}): escolha o quadro do circuito.`);
  const nome = p.circuitosEletricos?.[d.circuitoId]?.nome ?? d.circuitoId;
  return comPlano(`Atribuir o circuito ${nome} ao quadro ${q.nome}`, [{ type: 'moveCircuitoEletrico', id: d.circuitoId, quadroId: q.id }]);
}

/** Primeira porta de eletroduto sem ligação do dispositivo (origem do traçado), se houver. */
function portaLivreDeEletroduto(p: Project, c: Component | undefined): string | null {
  if (!c) return null;
  return portasNoMundo(p, c).find((l) => l.dominio === 'eletroduto' && c.ligacoes?.[l.id] === undefined)?.id ?? null;
}

function semEletroduto(p: Project, d: Diagnostico): ResultadoCorrecao {
  const c = componenteDe(p, d.elementId);
  const porta = portaLivreDeEletroduto(p, c);
  const motivo = 'Sem correção automática: o caminho do eletroduto depende do traçado.';
  return porta && c ? semCorrecao(motivo, { componentId: c.id, ligacaoId: porta }) : semCorrecao(motivo);
}

/** Corrugado com canto fechado: não há correção segura sem mover o canto (o trecho vizinho muda de caminho). */
function corrigirCurvatura(p: Project, d: Diagnostico): ResultadoCorrecao {
  const c = componenteDe(p, d.elementId);
  const falta = Math.max(0, (d.valor ?? 0) - (d.limite ?? 0));
  return semCorrecao(`O trecho ${c ? nomeDoComponente(p, c) + ' ' : ''}precisa de mais ${mm(falta / 1000)} mm entre os cantos: afaste um dos cantos ou use um trecho mais longo.`); // units-ok: texto em mm do plano (diagnóstico em mm por contrato)
}

const SEM: Partial<Record<Diagnostico['codigo'], string>> = {
  ponto_potencia_zero: 'A potência do ponto é decisão do usuário.',
  quadro_sem_posicao: 'O quadro precisa de mais posições ou de outro quadro: decisão do usuário.',
  curvas_entre_caixas: 'Reduzir as curvas pede novo traçado do eletroduto.',
  rede_sem_saida: 'A saída da rede é decisão do projeto.',
  conexao_invalida: 'A conexão gravada aponta para uma peça inexistente.',
};

/** Plano da correção do aviso `d` (função pura), ou o motivo (e, nos eletrodutos, a origem do traçado) quando não há correção automática segura. */
export function planejarCorrecao(p: Project, d: Diagnostico): ResultadoCorrecao {
  try {
    switch (d.codigo) {
      case 'conexao_afastada': return causaColada(p, d) ?? corrigirAfastada(p, d);
      case 'conexoes_coladas': return corrigirColadas(p, d);
      case 'ligacao_aberta': return corrigirAberta(p, d);
      case 'incompativel': return causaColada(p, d) ?? corrigirIncompativel(p, d);
      case 'inclinacao_fora_limite': return corrigirInclinacao(p, d);
      case 'curvatura_fechada': return corrigirCurvatura(p, d);
      case 'circuito_sem_quadro': return corrigirCircuitoSemQuadro(p, d);
      case 'ponto_sem_eletroduto':
      case 'dispositivo_sem_eletroduto': return semEletroduto(p, d);
      default: return semCorrecao(SEM[d.codigo] ?? 'Sem correção automática.');
    }
  } catch (e) {
    return semCorrecao(`Não foi possível planejar a correção: ${e instanceof Error ? e.message : String(e)}`);
  }
}
