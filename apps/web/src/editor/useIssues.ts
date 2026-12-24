import { useEffect, useState } from 'react';
import { cortinaAvisosDeGeometria, cortinaAvisosSemKernel, guardaCorpoAvisosDeGeometria, massaAvisosDoProjeto, servicoCortina, servicoGuardaCorpo, servicoMassa, servicoTerreno, temCortina } from '@hestia/engine';
import { isGuardaCorpo, isMass, type Project, type ValidationIssue } from '@hestia/model';
import { useProject } from './controller.ts';
import { useI18n } from './i18n.ts';
import { agendarAvisos } from './avisosProjeto.ts';
import { avisosGeometriaLote } from './loteVista.ts';

/**
 * Avisos de geometria degenerada dos guarda-corpos (trecho que vira ponto, deslocamento maior que a largura, caminho com vértices repetidos...), medidos
 * pelo kernel Rust na thread principal (o worker de avisos não tem kernel). Vazio sem guarda-corpo ou com o kernel ainda não pronto.
 */
export function avisosGeometriaGuardaCorpo(p: Project, lang = useI18n.getState().lang): ValidationIssue[] {
  if (!Object.values(p.elements).some(isGuardaCorpo)) return [];
  return guardaCorpoAvisosDeGeometria(p, servicoGuardaCorpo().avisos(p), lang);
}

/**
 * Avisos da parede cortina (decisão 0056): as medidas vêm do kernel Rust; sem o kernel pronto aparece o aviso `cortina-sem-kernel` (a cortina vira só o eixo).
 * Vazio sem cortina no projeto.
 */
export function avisosGeometriaCortina(p: Project, lang = useI18n.getState().lang): ValidationIssue[] {
  if (!temCortina(p)) return [];
  const s = servicoCortina();
  return s.pronto() ? cortinaAvisosDeGeometria(s.avisos(p), lang) : cortinaAvisosSemKernel(p, lang);
}

/**
 * Avisos do terreno (A.6): os seis do kernel (pontos de mesmo lugar com cotas diferentes, linha que cruza, regiões sobrepostas, precisão reduzida, sem
 * triângulos, região fora do terreno) e, sem o kernel pronto, `terreno-sem-kernel` (ou `terreno-invalido` se ele recusou os dados). Cada um aponta para
 * o terreno ou para a região (o "Ir para" de `goToIssue`). Vazio sem terreno no projeto.
 */
export function avisosGeometriaTerreno(p: Project, lang = useI18n.getState().lang): ValidationIssue[] {
  return servicoTerreno().avisosDoPainel(p, lang);
}

/**
 * Avisos da massa (plano de massa, A.5; ficha U2): as medidas vêm do kernel (consulta 145) e `massaAvisosDoProjeto` monta o texto, com o
 * "Ir para" pela massa. Sem massa no projeto, vazio. Sem kernel, cada massa ganha `massa-sem-kernel`; massa recusada, `massa-invalida`.
 */
export function avisosGeometriaMassa(p: Project, lang = useI18n.getState().lang): ValidationIssue[] {
  if (!Object.values(p.elements).some(isMass)) return [];
  return massaAvisosDoProjeto(p, servicoMassa(), lang);
}

/**
 * Avisos de validação do projeto atual. `conferindo` é verdadeiro enquanto a lista ainda não é a do modelo atual (quem chama não pode
 * afirmar "sem avisos" nesse intervalo). Todo modelo é validado depois de SETTLE_MS sem novas mudanças (até lá, mostra o
 * resultado anterior; na abertura, lista vazia). Antes, modelos com até 2000 elementos eram validados na mesma renderização,
 * o que somava o custo dos avisos à abertura. O resultado final é o mesmo: `agendarAvisos` usa `avisosDoProjeto`.
 * Os avisos de geometria do guarda-corpo, da cortina, da massa e do terreno (kernel) entram depois, no mesmo tempo de silêncio, e são refeitos quando o kernel fica pronto.
 */
export function useIssues(): { issues: ValidationIssue[]; conferindo: boolean } {
  const project = useProject();
  const [settled, setSettled] = useState<{ de: Project | null; lista: ValidationIssue[] }>({ de: null, lista: [] });
  const [kernelPronto, setKernelPronto] = useState(0);
  useEffect(() => servicoGuardaCorpo().aoMudarPronto(() => setKernelPronto((n) => n + 1)), []);
  useEffect(() => servicoCortina().aoMudarPronto(() => setKernelPronto((n) => n + 1)), []);
  useEffect(() => servicoTerreno().aoMudarPronto(() => setKernelPronto((n) => n + 1)), []);
  useEffect(() => servicoMassa().aoMudarPronto(() => setKernelPronto((n) => n + 1)), []);
  useEffect(
    () =>
      agendarAvisos(project, (a) =>
        setSettled({ de: project, lista: [...a, ...avisosGeometriaGuardaCorpo(project), ...avisosGeometriaCortina(project), ...avisosGeometriaMassa(project), ...avisosGeometriaTerreno(project), ...avisosGeometriaLote(project)] }),
      ),
    // `kernelPronto` refaz a lista quando o kernel carrega ou é trocado.
    [project, kernelPronto],
  );
  return { issues: settled.lista, conferindo: settled.de !== project };
}
