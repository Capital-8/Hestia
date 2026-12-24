import { levelElevation, type Component, type Familia, type Project } from '@hestia/model';
import { categoriaDaFamilia, extensaoVerticalDoComponente } from '@hestia/engine';

/*
 * No eletroduto a descida até tomada, interruptor ou caixa não é uma prumada de projeto: só leva etiqueta a subida que passa de um
 * pavimento a outro.
 */

/** Quanto a subida precisa passar abaixo (laje) e acima do piso de um pavimento para contar como passagem. */
const ABAIXO_M = 0.15;
const ACIMA_M = 0.05;

/**
 * A prumada deste trecho leva rótulo? Tubulação hidráulica sempre. Eletroduto e eletrocalha só quando mudam de pavimento: a subida
 * está ligada a algo de outro pavimento, ou tem uma ponta solta e atravessa o piso de um pavimento (riser ainda por ligar). Ligada
 * nas duas pontas a coisas do próprio pavimento, é a descida até tomada, interruptor ou caixa.
 */
export function prumadaLevaRotulo(p: Project, c: Component, familia: Familia | undefined, ehTrechoVertical: (v: Component) => boolean): boolean {
  if (familia?.categoria !== 'eletroduto' && familia?.categoria !== 'eletrocalha') return true;
  const trecho: Component[] = [c];
  const vistos = new Set<string>([c.id]);
  let pontaSolta = false;
  for (let i = 0; i < trecho.length; i++) {
    const ligadas = Object.values(trecho[i]!.ligacoes ?? {});
    if (ligadas.length < 2) pontaSolta = true;
    for (const { componenteId } of ligadas) {
      const v = p.elements[componenteId];
      if (v?.kind !== 'component' || vistos.has(v.id)) continue;
      vistos.add(v.id);
      if (v.levelId !== c.levelId) return true;
      // Segue pelas curvas e luvas e pelos trechos de pé seguintes; para no trecho deitado ou no aparelho.
      const conexao = categoriaDaFamilia(v.familyId) !== null && p.componentFamilies?.[v.familyId]?.categoria === familia.categoria;
      if (conexao || (Math.hypot(v.x - c.x, v.y - c.y) < 0.01 && ehTrechoVertical(v))) trecho.push(v);
    }
  }
  if (!pontaSolta) return false;
  const faixas = trecho.filter(ehTrechoVertical).map((v) => extensaoVerticalDoComponente(p, v)).filter((f) => f !== null);
  if (faixas.length === 0) return false;
  const z0 = Math.min(...faixas.map((f) => f.z0));
  const z1 = Math.max(...faixas.map((f) => f.z1));
  return p.levels.some((l) => z0 < levelElevation(p, l.id) - ABAIXO_M && z1 > levelElevation(p, l.id) + ACIMA_M);
}
