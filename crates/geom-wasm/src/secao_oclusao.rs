//! Oclusão de linha oculta e uniões em lote para cortes e elevações, em Rust/Wasm.
//!
//! Espelha:
//! - `packages/engine/src/sectionOcclusion.ts` (`visibleParts`, `cotaKeys`, `GradeDeCaixas`, `subtrairEmLotes`, `frontRegion`)
//! - `groupBeyond`, `cutRegions` e `silhouette` em `packages/engine/src/section.ts`
//!
//! Toda a geometria intermediária permanece quantizada em `IntPoint<i64>` (escala `1e6`, 1 µm),
//! usando `i_overlay` diretamente — zero travessia JS<->Wasm entre itens, zero alocação de
//! objetos `{ x, y }` intermediários e zero re-quantização entre operações booleanas consecutivas.

use std::collections::HashMap;

use i_overlay::core::fill_rule::FillRule;
use i_overlay::core::overlay::{Overlay, ShapeType};
use i_overlay::core::overlay_rule::OverlayRule;
use i_overlay::i_float::int::point::IntPoint;

use crate::ops::ESCALA;
use crate::ERRO_ENTRADA;

const INV_ESCALA: f64 = 1.0 / ESCALA;
const LIMITE_ESCALADO: f64 = 9.0e15;

// Constantes espelhadas de `sectionOcclusion.ts`.
const MIN_VISIBLE_AREA: f64 = 1e-6;
const MIN_VISIBLE_WIDTH: f64 = 1e-5;
const COTA_EPS: f64 = 1e-6;
const WALL_KEY_EPS: f64 = 1e-7;
const DEPTH_EPS: f64 = 1e-6;
const MAX_CELULAS_POR_CAIXA: usize = 64;
const VERTICES_LEVES: usize = 400;
const OCLUSOR_COMPLEXO: usize = 500;
const MAX_OCLUSORES_POR_PASSADA: usize = 8;
const LOTE_DE_OCLUSORES: usize = 4;
const VERTICES_POR_LOTE: usize = 96;
const FOLGA_UNIAO_INT: i64 = 10; // 1e-5 m * 1e6
const MIN_OPERANDOS_COMPONENTES: usize = 12;

type Pt = IntPoint<i64>;
type RingI = Vec<Pt>;
type PolyI = Vec<RingI>;
type MultiI = Vec<PolyI>;

#[derive(Clone, Copy)]
struct BoxF {
    min_x: f64,
    min_y: f64,
    max_x: f64,
    max_y: f64,
}

impl BoxF {
    #[inline(always)]
    fn vazio() -> Self {
        Self { min_x: f64::INFINITY, min_y: f64::INFINITY, max_x: f64::NEG_INFINITY, max_y: f64::NEG_INFINITY }
    }

    #[inline(always)]
    fn expandir(&mut self, x: f64, y: f64) {
        if x < self.min_x { self.min_x = x; }
        if y < self.min_y { self.min_y = y; }
        if x > self.max_x { self.max_x = x; }
        if y > self.max_y { self.max_y = y; }
    }

    #[inline(always)]
    fn sobrepoe(&self, o: &BoxF, eps: f64) -> bool {
        self.min_x <= o.max_x + eps
            && self.max_x >= o.min_x - eps
            && self.min_y <= o.max_y + eps
            && self.max_y >= o.min_y - eps
    }
}

#[derive(Clone, Copy)]
struct BoxI {
    min_x: i64,
    min_y: i64,
    max_x: i64,
    max_y: i64,
}

impl BoxI {
    #[inline(always)]
    fn vazio() -> Self {
        Self { min_x: i64::MAX, min_y: i64::MAX, max_x: i64::MIN, max_y: i64::MIN }
    }

    #[inline(always)]
    fn sobrepoe(&self, o: &BoxI, eps: i64) -> bool {
        self.min_x <= o.max_x.saturating_add(eps)
            && self.max_x >= o.min_x.saturating_sub(eps)
            && self.min_y <= o.max_y.saturating_add(eps)
            && self.max_y >= o.min_y.saturating_sub(eps)
    }

    #[inline(always)]
    fn para_f64(&self) -> BoxF {
        BoxF {
            min_x: self.min_x as f64 * INV_ESCALA,
            min_y: self.min_y as f64 * INV_ESCALA,
            max_x: self.max_x as f64 * INV_ESCALA,
            max_y: self.max_y as f64 * INV_ESCALA,
        }
    }
}

#[inline(always)]
fn quantizar_i64(valor: f64) -> Result<i64, u32> {
    if !valor.is_finite() {
        return Err(ERRO_ENTRADA);
    }
    let escalado = valor * ESCALA;
    if !escalado.is_finite() || escalado.abs() > LIMITE_ESCALADO {
        return Err(ERRO_ENTRADA);
    }
    Ok((escalado + 0.5).floor() as i64)
}

#[inline(always)]
fn area2_int(anel: &[Pt]) -> i128 {
    let n = anel.len();
    if n < 3 {
        return 0;
    }
    let mut s: i128 = 0;
    for i in 0..n {
        let a = anel[i];
        let b = anel[(i + 1) % n];
        s += (a.x as i128) * (b.y as i128) - (b.x as i128) * (a.y as i128);
    }
    s
}

#[inline(always)]
fn area_e_perimetro_int(m: &MultiI) -> (f64, f64) {
    let mut a2_total: i128 = 0;
    let mut per_int: f64 = 0.0;
    for poly in m {
        for (ri, ring) in poly.iter().enumerate() {
            let n = ring.len();
            if n < 3 {
                continue;
            }
            let mut a2: i128 = 0;
            for i in 0..n {
                let p = ring[i];
                let q = ring[(i + 1) % n];
                a2 += (p.x as i128) * (q.y as i128) - (q.x as i128) * (p.y as i128);
                let dx = (q.x - p.x) as f64;
                let dy = (q.y - p.y) as f64;
                per_int += (dx * dx + dy * dy).sqrt();
            }
            // No i_overlay, externo é positivo (CCW) e furo negativo (CW), então a soma
            // algébrica dá a área líquida; caso algum anel esteja invertido, usa sinal do índice.
            if ri == 0 {
                a2_total += a2.abs();
            } else {
                a2_total -= a2.abs();
            }
        }
    }
    let area = (a2_total as f64 * 0.5) * (INV_ESCALA * INV_ESCALA);
    let per = per_int * INV_ESCALA;
    (area.max(0.0), per)
}

#[inline(always)]
fn vertices_multi(m: &MultiI) -> usize {
    let mut total = 0usize;
    for p in m {
        for r in p {
            total += r.len();
        }
    }
    total
}

#[inline(always)]
fn box_multi_i(m: &MultiI) -> BoxI {
    let mut b = BoxI::vazio();
    for p in m {
        for r in p {
            for pt in r {
                if pt.x < b.min_x { b.min_x = pt.x; }
                if pt.y < b.min_y { b.min_y = pt.y; }
                if pt.x > b.max_x { b.max_x = pt.x; }
                if pt.y > b.max_y { b.max_y = pt.y; }
            }
        }
    }
    b
}

#[inline(always)]
fn normalizar_anel_int(anel: &mut RingI, externo: bool) {
    // Remove pontos consecutivos idênticos (e fechamento repetido).
    let mut out: RingI = Vec::with_capacity(anel.len());
    for &p in anel.iter() {
        if out.last().map_or(true, |q| q.x != p.x || q.y != p.y) {
            out.push(p);
        }
    }
    while out.len() > 1 && out[0].x == out[out.len() - 1].x && out[0].y == out[out.len() - 1].y {
        out.pop();
    }
    if out.len() < 3 {
        out.clear();
        *anel = out;
        return;
    }
    let a2 = area2_int(&out);
    if externo && a2 < 0 {
        out.reverse();
    } else if !externo && a2 > 0 {
        out.reverse();
    }
    *anel = out;
}

#[inline(always)]
fn orientar_para_i_overlay(m: MultiI) -> MultiI {
    // `i_overlay` espera externo anti-horário (positivo) e furos horários (negativo).
    // Os resultados já saem assim, mas normalizamos sempre na entrada.
    m
}

fn decodificar_multi(
    coords: &[f64],
    ring_starts: &[u32],
    poly_starts: &[u32],
    poly_ini: usize,
    poly_fim: usize,
) -> Result<(MultiI, BoxF), u32> {
    let mut multi: MultiI = Vec::with_capacity(poly_fim.saturating_sub(poly_ini));
    let mut bf = BoxF::vazio();
    let n_rings = ring_starts.len().saturating_sub(1);
    for pi in poly_ini..poly_fim {
        let r0 = poly_starts[pi] as usize;
        let r1 = poly_starts[pi + 1] as usize;
        if r0 >= r1 || r1 > n_rings {
            continue;
        }
        let mut poly: PolyI = Vec::with_capacity(r1 - r0);
        for ri in r0..r1 {
            let v0 = ring_starts[ri] as usize;
            let v1 = ring_starts[ri + 1] as usize;
            if v1 < v0 || v1 * 2 > coords.len() {
                return Err(ERRO_ENTRADA);
            }
            if v1 - v0 < 3 {
                if ri == r0 {
                    break;
                }
                continue;
            }
            let mut ring: RingI = Vec::with_capacity(v1 - v0);
            for vi in v0..v1 {
                let x = coords[vi * 2];
                let y = coords[vi * 2 + 1];
                let qx = quantizar_i64(x)?;
                let qy = quantizar_i64(y)?;
                bf.expandir(x, y);
                ring.push(Pt::new(qx, qy));
            }
            normalizar_anel_int(&mut ring, ri == r0);
            if ring.len() < 3 {
                if ri == r0 {
                    break;
                }
                continue;
            }
            poly.push(ring);
        }
        if !poly.is_empty() && poly[0].len() >= 3 {
            multi.push(poly);
        }
    }
    Ok((multi, bf))
}

#[inline(always)]
fn adicionar_multi(ov: &mut Overlay<i64>, m: &MultiI, tipo: ShapeType) {
    for poly in m {
        for ring in poly {
            if ring.len() >= 3 {
                ov.add_contour(ring, tipo);
            }
        }
    }
}

fn diferenca_int(sujeito: &MultiI, clips: &[&MultiI]) -> MultiI {
    if sujeito.is_empty() {
        return Vec::new();
    }
    let mut cap = vertices_multi(sujeito);
    let mut tem_clip = false;
    for c in clips {
        let v = vertices_multi(c);
        if v > 0 {
            cap += v;
            tem_clip = true;
        }
    }
    if !tem_clip {
        return sujeito.clone();
    }
    let mut ov: Overlay<i64> = Overlay::new(cap);
    adicionar_multi(&mut ov, sujeito, ShapeType::Subject);
    for c in clips {
        if !c.is_empty() {
            adicionar_multi(&mut ov, c, ShapeType::Clip);
        }
    }
    orientar_para_i_overlay(ov.overlay(OverlayRule::Difference, FillRule::NonZero))
}

fn intersecao_int(a: &MultiI, b: &MultiI) -> MultiI {
    if a.is_empty() || b.is_empty() {
        return Vec::new();
    }
    let cap = vertices_multi(a) + vertices_multi(b);
    let mut ov: Overlay<i64> = Overlay::new(cap);
    adicionar_multi(&mut ov, a, ShapeType::Subject);
    adicionar_multi(&mut ov, b, ShapeType::Clip);
    orientar_para_i_overlay(ov.overlay(OverlayRule::Intersect, FillRule::NonZero))
}

fn uniao_simples_int(partes: &[&MultiI]) -> MultiI {
    let mut cap = 0usize;
    let mut nao_vazios = 0usize;
    let mut unico: Option<&MultiI> = None;
    for p in partes {
        let v = vertices_multi(p);
        if v > 0 {
            cap += v;
            nao_vazios += 1;
            unico = Some(p);
        }
    }
    if nao_vazios == 0 {
        return Vec::new();
    }
    if nao_vazios == 1 {
        return unico.unwrap().clone();
    }
    let mut ov: Overlay<i64> = Overlay::new(cap);
    for p in partes {
        if !p.is_empty() {
            adicionar_multi(&mut ov, p, ShapeType::Subject);
        }
    }
    orientar_para_i_overlay(ov.overlay(OverlayRule::Union, FillRule::NonZero))
}

/// União por componentes conexos de caixa envolvente (espelha `componentesDaUniao` + dobra
/// balanceada quando o componente é muito grande). Tudo permanece em `IntPoint<i64>`.
fn uniao_em_lote_int(partes: &[MultiI]) -> MultiI {
    let ativos: Vec<&MultiI> = partes.iter().filter(|m| !m.is_empty()).collect();
    if ativos.is_empty() {
        return Vec::new();
    }
    if ativos.len() == 1 {
        return ativos[0].clone();
    }
    if ativos.len() < MIN_OPERANDOS_COMPONENTES {
        return uniao_simples_int(&ativos);
    }

    let n = ativos.len();
    let caixas: Vec<BoxI> = ativos.iter().map(|m| box_multi_i(m)).collect();
    let mut total = BoxI::vazio();
    for b in &caixas {
        if b.min_x < total.min_x { total.min_x = b.min_x; }
        if b.min_y < total.min_y { total.min_y = b.min_y; }
        if b.max_x > total.max_x { total.max_x = b.max_x; }
        if b.max_y > total.max_y { total.max_y = b.max_y; }
    }
    let span_x = (total.max_x.saturating_sub(total.min_x)) as f64;
    let span_y = (total.max_y.saturating_sub(total.min_y)) as f64;
    let cols = ((n as f64).sqrt().ceil() as usize).clamp(1, 512);
    let lado = (span_x / cols as f64).max(span_y / cols as f64).max(1.0);
    let mut grade = GradeDeCaixas::nova(
        total.min_x as f64,
        total.min_y as f64,
        lado,
        cols + 1,
        caixas.iter().map(|b| b.para_f64_raw()).collect(),
    );

    let mut pai: Vec<usize> = (0..n).collect();
    fn raiz(pai: &mut [usize], mut i: usize) -> usize {
        while pai[i] != i {
            let p = pai[i];
            pai[i] = pai[p];
            i = pai[i];
        }
        i
    }
    let mut buf: Vec<usize> = Vec::new();
    let folga_f = FOLGA_UNIAO_INT as f64;
    for i in 0..n {
        let bi = caixas[i].para_f64_raw();
        grade.consultar_mut_into(&bi, folga_f, &mut buf);
        for &j in &buf {
            if j <= i {
                continue;
            }
            let a = raiz(&mut pai, i);
            let b = raiz(&mut pai, j);
            if a != b {
                let (lo, hi) = if a < b { (a, b) } else { (b, a) };
                pai[hi] = lo;
            }
        }
    }

    let mut grupos: HashMap<usize, Vec<&MultiI>> = HashMap::new();
    for i in 0..n {
        let r = raiz(&mut pai, i);
        grupos.entry(r).or_default().push(ativos[i]);
    }
    let mut chaves: Vec<usize> = grupos.keys().copied().collect();
    chaves.sort_unstable();
    let mut saida: MultiI = Vec::new();
    for k in chaves {
        let comp = &grupos[&k];
        if comp.len() == 1 {
            saida.extend(comp[0].iter().cloned());
        } else {
            saida.extend(uniao_componente_int(comp));
        }
    }
    saida
}

fn uniao_componente_int(comp: &[&MultiI]) -> MultiI {
    // Em componentes grandes com algum operando > 500 vértices, dobra do menor para o maior
    // (evita explosão de interseções de todos contra todos em uma única passada).
    const LIMITE_UNIAO_PESADA: usize = 500;
    if comp.len() >= 3 {
        let tamanhos: Vec<usize> = comp.iter().map(|m| vertices_multi(m)).collect();
        let max_v = tamanhos.iter().copied().max().unwrap_or(0);
        if max_v >= LIMITE_UNIAO_PESADA {
            let mut ordem: Vec<usize> = (0..comp.len()).collect();
            ordem.sort_by(|&i, &j| tamanhos[i].cmp(&tamanhos[j]).then_with(|| i.cmp(&j)));
            // Agrupa primeiro operandos pequenos em um único overlay, depois dobra os grandes.
            let mut acc: MultiI = Vec::new();
            let mut pequenos: Vec<&MultiI> = Vec::new();
            let mut soma_peq = 0usize;
            for idx in ordem {
                let v = tamanhos[idx];
                if v < LIMITE_UNIAO_PESADA && soma_peq + v <= 2000 {
                    pequenos.push(comp[idx]);
                    soma_peq += v;
                    continue;
                }
                if !pequenos.is_empty() {
                    let u_peq = uniao_simples_int(&pequenos);
                    pequenos.clear();
                    soma_peq = 0;
                    acc = if acc.is_empty() { u_peq } else { uniao_simples_int(&[&acc, &u_peq]) };
                }
                acc = if acc.is_empty() { comp[idx].clone() } else { uniao_simples_int(&[&acc, comp[idx]]) };
            }
            if !pequenos.is_empty() {
                let u_peq = uniao_simples_int(&pequenos);
                acc = if acc.is_empty() { u_peq } else { uniao_simples_int(&[&acc, &u_peq]) };
            }
            return acc;
        }
    }
    uniao_simples_int(comp)
}

impl BoxI {
    #[inline(always)]
    fn para_f64_raw(&self) -> BoxF {
        BoxF {
            min_x: self.min_x as f64,
            min_y: self.min_y as f64,
            max_x: self.max_x as f64,
            max_y: self.max_y as f64,
        }
    }
}

/// Grade espacial uniforme sobre caixas, espelhando `GradeDeCaixas` de `sectionOcclusion.ts`.
struct GradeDeCaixas {
    x0: f64,
    y0: f64,
    lado: f64,
    colunas: usize,
    celulas: HashMap<usize, Vec<usize>>,
    grandes: Vec<usize>,
    caixas: Vec<BoxF>,
    visto: Vec<u32>,
    carimbo: u32,
}

impl GradeDeCaixas {
    fn nova(x0: f64, y0: f64, lado: f64, colunas: usize, caixas_iniciais: Vec<BoxF>) -> Self {
        let mut g = Self {
            x0,
            y0,
            lado: lado.max(1e-9),
            colunas: colunas.max(1),
            celulas: HashMap::new(),
            grandes: Vec::new(),
            caixas: Vec::with_capacity(caixas_iniciais.len()),
            visto: vec![0u32; caixas_iniciais.len()],
            carimbo: 0,
        };
        for b in caixas_iniciais {
            g.add(b);
        }
        g
    }

    fn vazia(x0: f64, y0: f64, lado: f64, colunas: usize) -> Self {
        Self {
            x0,
            y0,
            lado: lado.max(1e-9),
            colunas: colunas.max(1),
            celulas: HashMap::new(),
            grandes: Vec::new(),
            caixas: Vec::new(),
            visto: Vec::new(),
            carimbo: 0,
        }
    }

    #[inline(always)]
    fn faixa(&self, min: f64, max: f64, origem: f64) -> (usize, usize) {
        let n = self.colunas as isize;
        let i0 = ((min - origem) / self.lado).floor() as isize;
        let i1 = ((max - origem) / self.lado).floor() as isize;
        let a = i0.clamp(0, n - 1) as usize;
        let b = i1.clamp(0, n - 1) as usize;
        (a, b)
    }

    fn add(&mut self, b: BoxF) {
        let k = self.caixas.len();
        self.caixas.push(b);
        if self.visto.len() <= k {
            self.visto.push(0);
        }
        let (i0, i1) = self.faixa(b.min_x, b.max_x, self.x0);
        let (j0, j1) = self.faixa(b.min_y, b.max_y, self.y0);
        if (i1 - i0 + 1).saturating_mul(j1 - j0 + 1) > MAX_CELULAS_POR_CAIXA {
            self.grandes.push(k);
            return;
        }
        for i in i0..=i1 {
            for j in j0..=j1 {
                let chave = i * self.colunas + j;
                self.celulas.entry(chave).or_default().push(k);
            }
        }
    }

    fn consultar_mut_into(&mut self, box_q: &BoxF, eps: f64, out: &mut Vec<usize>) {
        self.carimbo = self.carimbo.wrapping_add(1);
        if self.carimbo == 0 {
            self.visto.fill(0);
            self.carimbo = 1;
        }
        let carimbo = self.carimbo;
        out.clear();
        let (i0, i1) = self.faixa(box_q.min_x - eps, box_q.max_x + eps, self.x0);
        let (j0, j1) = self.faixa(box_q.min_y - eps, box_q.max_y + eps, self.y0);
        for i in i0..=i1 {
            for j in j0..=j1 {
                if let Some(lista) = self.celulas.get(&(i * self.colunas + j)) {
                    for &k in lista {
                        if self.visto[k] == carimbo {
                            continue;
                        }
                        self.visto[k] = carimbo;
                        if self.caixas[k].sobrepoe(box_q, eps) {
                            out.push(k);
                        }
                    }
                }
            }
        }
        for &k in &self.grandes {
            if self.visto[k] == carimbo {
                continue;
            }
            self.visto[k] = carimbo;
            if self.caixas[k].sobrepoe(box_q, eps) {
                out.push(k);
            }
        }
        out.sort_unstable();
    }
}

#[derive(Clone, Copy)]
struct Plano {
    c: f64,
    a: f64,
    b: f64,
}

#[inline(always)]
fn mesmo_plano(p: Plano, q: Plano) -> bool {
    (p.c - q.c).abs() < 1e-3 && (p.a - q.a).abs() < 1e-4 && (p.b - q.b).abs() < 1e-4
}

fn front_region_int(front: Plano, back: Plano, box_f: BoxF, win_ties: bool) -> Result<MultiI, u32> {
    let c = front.c - back.c + if win_ties { -DEPTH_EPS } else { DEPTH_EPS };
    let a = front.a - back.a;
    let b = front.b - back.b;
    let pad = 1.0;
    let ring_in = [
        [box_f.min_x - pad, box_f.min_y - pad],
        [box_f.max_x + pad, box_f.min_y - pad],
        [box_f.max_x + pad, box_f.max_y + pad],
        [box_f.min_x - pad, box_f.max_y + pad],
    ];
    let mut out: Vec<[f64; 2]> = Vec::with_capacity(6);
    for i in 0..4 {
        let p = ring_in[i];
        let q = ring_in[(i + 1) % 4];
        let fp = -(c + a * p[0] + b * p[1]);
        let fq = -(c + a * q[0] + b * q[1]);
        if fp >= 0.0 {
            out.push(p);
        }
        if (fp >= 0.0) != (fq >= 0.0) {
            let k = fp / (fp - fq);
            out.push([p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]);
        }
    }
    if out.len() < 3 {
        return Ok(Vec::new());
    }
    let mut ring: RingI = Vec::with_capacity(out.len());
    for pt in out {
        ring.push(Pt::new(quantizar_i64(pt[0])?, quantizar_i64(pt[1])?));
    }
    normalizar_anel_int(&mut ring, true);
    if ring.len() < 3 {
        return Ok(Vec::new());
    }
    Ok(vec![vec![ring]])
}

fn subtrair_em_lotes_int(poligonos: &MultiI, oclusores: &[&MultiI]) -> MultiI {
    if poligonos.is_empty() || oclusores.is_empty() {
        return poligonos.clone();
    }
    let tamanhos: Vec<usize> = oclusores.iter().map(|m| vertices_multi(m)).collect();
    let soma: usize = tamanhos.iter().sum();
    let max_t: usize = tamanhos.iter().copied().max().unwrap_or(0);
    if soma <= VERTICES_LEVES || max_t < OCLUSOR_COMPLEXO {
        if oclusores.len() <= MAX_OCLUSORES_POR_PASSADA {
            return diferenca_int(poligonos, oclusores);
        }
        let mut resto = poligonos.clone();
        let mut i = 0usize;
        while i < oclusores.len() && !resto.is_empty() {
            let fim = (i + LOTE_DE_OCLUSORES).min(oclusores.len());
            resto = diferenca_int(&resto, &oclusores[i..fim]);
            i = fim;
        }
        return resto;
    }
    let mut ordem: Vec<usize> = (0..oclusores.len()).collect();
    ordem.sort_by(|&i, &j| tamanhos[i].cmp(&tamanhos[j]).then_with(|| i.cmp(&j)));
    let mut resto = poligonos.clone();
    let mut lote: Vec<&MultiI> = Vec::new();
    let mut lote_v = 0usize;
    let descarregar = |resto: &mut MultiI, lote: &mut Vec<&MultiI>, lote_v: &mut usize| {
        if lote.is_empty() {
            return;
        }
        *resto = diferenca_int(resto, lote);
        lote.clear();
        *lote_v = 0;
    };
    for i in ordem {
        if resto.is_empty() {
            break;
        }
        let o = oclusores[i];
        if lote_v + tamanhos[i] > VERTICES_POR_LOTE {
            descarregar(&mut resto, &mut lote, &mut lote_v);
        }
        if resto.is_empty() {
            break;
        }
        let c = box_multi_i(&resto);
        let d = box_multi_i(o);
        if !c.sobrepoe(&d, 1) {
            continue;
        }
        lote.push(o);
        lote_v += tamanhos[i];
    }
    descarregar(&mut resto, &mut lote, &mut lote_v);
    resto
}

struct ItemEntrada {
    polys: MultiI,
    box_f: BoxF,
    depth: f64,
    rank: u32,
    passive: bool,
    cota: Option<(f64, f64, bool)>, // (bottom, top, wall)
    plane: Option<Plano>,
}

fn cota_keys(itens: &[ItemEntrada]) -> Vec<Option<f64>> {
    let horizontal: Vec<usize> = itens
        .iter()
        .enumerate()
        .filter_map(|(i, it)| match it.cota {
            Some((_, _, false)) if !it.polys.is_empty() => Some(i),
            _ => None,
        })
        .collect();
    itens
        .iter()
        .map(|it| {
            let (bottom, top, wall) = it.cota?;
            if it.polys.is_empty() {
                return None;
            }
            if !wall {
                return Some(top);
            }
            let mut key = top;
            for &j in &horizontal {
                let other = &itens[j];
                let (ob, ot, _) = other.cota.unwrap();
                if !it.box_f.sobrepoe(&other.box_f, 0.0) {
                    continue;
                }
                if ob <= bottom + COTA_EPS && top <= ot + COTA_EPS {
                    if ot > key {
                        key = ot;
                    }
                }
            }
            Some(key + WALL_KEY_EPS)
        })
        .collect()
}

struct AtivoGrade {
    idx: usize,
    polys: MultiI,
    box_f: BoxF,
}

fn resolver_visiveis(itens: Vec<ItemEntrada>) -> Result<Vec<MultiI>, u32> {
    let n_total = itens.len();
    let mut out: Vec<MultiI> = (0..n_total).map(|_| Vec::new()).collect();
    if n_total == 0 {
        return Ok(out);
    }
    let keys = cota_keys(&itens);
    let mut order: Vec<usize> = (0..n_total).filter(|&i| !itens[i].polys.is_empty()).collect();
    order.sort_by(|&i, &j| {
        let a = &itens[i];
        let b = &itens[j];
        let d = a.depth.partial_cmp(&b.depth).unwrap_or(std::cmp::Ordering::Equal);
        if d != std::cmp::Ordering::Equal {
            return d;
        }
        let r = a.rank.cmp(&b.rank);
        if r != std::cmp::Ordering::Equal {
            return r;
        }
        let ka = keys[i].unwrap_or(0.0);
        let kb = keys[j].unwrap_or(0.0);
        let k = kb.partial_cmp(&ka).unwrap_or(std::cmp::Ordering::Equal);
        if k != std::cmp::Ordering::Equal {
            return k;
        }
        i.cmp(&j)
    });

    let mut total = BoxF::vazio();
    for &i in &order {
        let b = itens[i].box_f;
        total.expandir(b.min_x, b.min_y);
        total.expandir(b.max_x, b.max_y);
    }
    let n = order.len();
    let colunas = ((n as f64).sqrt().ceil() as usize).clamp(1, 512);
    let lado = ((total.max_x - total.min_x) / colunas as f64)
        .max((total.max_y - total.min_y) / colunas as f64)
        .max(1e-6);
    let mut grade = GradeDeCaixas::vazia(total.min_x, total.min_y, lado, colunas + 1);
    let mut ativos: Vec<AtivoGrade> = Vec::with_capacity(n);
    let mut near: Vec<usize> = Vec::new();

    for &i in &order {
        let item = &itens[i];
        grade.consultar_mut_into(&item.box_f, 1e-9, &mut near);
        let passive = item.passive;
        let i_sloped = item.plane.map_or(false, |pl| pl.a != 0.0 || pl.b != 0.0);
        let pi = item.plane.unwrap_or(Plano { c: item.depth, a: 0.0, b: 0.0 });

        let visible: MultiI = if near.is_empty() {
            item.polys.clone()
        } else {
            // Se nenhum item envolvido for inclinado, evita clonar polígonos oclusores.
            let algum_inclinado = i_sloped
                || near.iter().any(|&k| {
                    itens[ativos[k].idx].plane.map_or(false, |pl| pl.a != 0.0 || pl.b != 0.0)
                });
            if !algum_inclinado {
                let refs: Vec<&MultiI> = near
                    .iter()
                    .filter_map(|&k| {
                        let m = &ativos[k].polys;
                        if m.is_empty() { None } else { Some(m) }
                    })
                    .collect();
                subtrair_em_lotes_int(&item.polys, &refs)
            } else {
                let mut temp: Vec<MultiI> = Vec::with_capacity(near.len());
                for &k in &near {
                    let o = &ativos[k];
                    let o_sloped = itens[o.idx].plane.map_or(false, |pl| pl.a != 0.0 || pl.b != 0.0);
                    if !i_sloped && !o_sloped {
                        temp.push(o.polys.clone());
                        continue;
                    }
                    let po = itens[o.idx].plane.unwrap_or(Plano { c: itens[o.idx].depth, a: 0.0, b: 0.0 });
                    if mesmo_plano(po, pi) {
                        temp.push(o.polys.clone());
                        continue;
                    }
                    let region = front_region_int(po, pi, o.box_f, true)?;
                    if !region.is_empty() {
                        let inter = intersecao_int(&o.polys, &region);
                        if !inter.is_empty() {
                            temp.push(inter);
                        }
                    }
                }
                let refs: Vec<&MultiI> = temp.iter().filter(|m| !m.is_empty()).collect();
                subtrair_em_lotes_int(&item.polys, &refs)
            }
        };

        if !visible.is_empty() && !passive {
            for &k in &near {
                let o_idx = ativos[k].idx;
                let o_sloped = itens[o_idx].plane.map_or(false, |pl| pl.a != 0.0 || pl.b != 0.0);
                if !i_sloped && !o_sloped {
                    continue;
                }
                let po = itens[o_idx].plane.unwrap_or(Plano { c: itens[o_idx].depth, a: 0.0, b: 0.0 });
                if mesmo_plano(po, pi) {
                    continue;
                }
                let region = front_region_int(pi, po, item.box_f, false)?;
                if region.is_empty() {
                    continue;
                }
                let covering = intersecao_int(&visible, &region);
                if covering.is_empty() {
                    continue;
                }
                let rest = if !ativos[k].polys.is_empty() {
                    diferenca_int(&ativos[k].polys, &[&covering])
                } else {
                    Vec::new()
                };
                out[o_idx] = rest.clone();
                ativos[k].polys = rest;
            }
        }

        if visible.is_empty() {
            continue;
        }
        let (area, per) = area_e_perimetro_int(&visible);
        if area < MIN_VISIBLE_AREA || per <= 0.0 || (2.0 * area) / per < MIN_VISIBLE_WIDTH {
            continue;
        }
        let vb = box_multi_i(&visible).para_f64();
        out[i] = visible.clone();
        if !passive {
            ativos.push(AtivoGrade { idx: i, polys: visible, box_f: vb });
            grade.add(vb);
        }
    }
    Ok(out)
}

// =========================================================================
// Buffers estáticos de saída e ABI WebAssembly
// =========================================================================

#[derive(Default)]
struct SaidaSecao {
    coords: Vec<f64>,
    ring_starts: Vec<u32>,
    poly_starts: Vec<u32>,
    item_starts: Vec<u32>,
}

impl SaidaSecao {
    fn limpar(&mut self) {
        self.coords.clear();
        self.ring_starts.clear();
        self.poly_starts.clear();
        self.item_starts.clear();
    }

    fn gravar(&mut self, itens: &[MultiI]) {
        self.limpar();
        self.ring_starts.push(0);
        self.poly_starts.push(0);
        self.item_starts.push(0);
        for m in itens {
            for poly in m {
                let mut gravou_anel = false;
                for ring in poly {
                    if ring.len() < 3 {
                        continue;
                    }
                    for pt in ring {
                        self.coords.push(pt.x as f64 * INV_ESCALA);
                        self.coords.push(pt.y as f64 * INV_ESCALA);
                    }
                    self.ring_starts.push((self.coords.len() / 2) as u32);
                    gravou_anel = true;
                }
                if gravou_anel {
                    self.poly_starts.push((self.ring_starts.len() - 1) as u32);
                }
            }
            self.item_starts.push((self.poly_starts.len() - 1) as u32);
        }
    }
}

static mut SAIDA: SaidaSecao = SaidaSecao {
    coords: Vec::new(),
    ring_starts: Vec::new(),
    poly_starts: Vec::new(),
    item_starts: Vec::new(),
};

#[cfg(target_arch = "wasm32")]
#[inline]
unsafe fn fatia<'a, T>(ptr: u32, len: u32) -> &'a [T] {
    if len == 0 {
        &[]
    } else {
        std::slice::from_raw_parts(ptr as *const T, len as usize)
    }
}

#[cfg(not(target_arch = "wasm32"))]
#[inline]
unsafe fn fatia<'a, T>(_ptr: u32, _len: u32) -> &'a [T] {
    &[]
}

#[no_mangle]
pub extern "C" fn secao_oc_coords_ptr() -> u32 {
    unsafe { SAIDA.coords.as_ptr() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_coords_len() -> u32 {
    unsafe { SAIDA.coords.len() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_ring_starts_ptr() -> u32 {
    unsafe { SAIDA.ring_starts.as_ptr() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_ring_starts_len() -> u32 {
    unsafe { SAIDA.ring_starts.len() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_poly_starts_ptr() -> u32 {
    unsafe { SAIDA.poly_starts.as_ptr() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_poly_starts_len() -> u32 {
    unsafe { SAIDA.poly_starts.len() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_item_starts_ptr() -> u32 {
    unsafe { SAIDA.item_starts.as_ptr() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_item_starts_len() -> u32 {
    unsafe { SAIDA.item_starts.len() as u32 }
}

#[no_mangle]
pub extern "C" fn secao_oc_liberar() {
    unsafe {
        SAIDA.coords = Vec::new();
        SAIDA.ring_starts = Vec::new();
        SAIDA.poly_starts = Vec::new();
        SAIDA.item_starts = Vec::new();
    }
}

/// Resolve `visibleParts(items)` inteiro em uma única travessia Wasm.
/// Retorna `0` em sucesso ou `2` (ERRO_ENTRADA) para o JS cair na reserva TypeScript.
#[no_mangle]
pub extern "C" fn secao_oc_visiveis(
    coords_ptr: u32, coords_len: u32,
    ring_starts_ptr: u32, ring_starts_len: u32,
    poly_starts_ptr: u32, poly_starts_len: u32,
    item_starts_ptr: u32, item_starts_len: u32,
    depths_ptr: u32,
    ranks_ptr: u32,
    flags_ptr: u32,
    cotas_ptr: u32,
    planes_ptr: u32,
) -> u32 {
    let n_items = item_starts_len.saturating_sub(1) as usize;
    unsafe {
        if item_starts_len == 0 {
            SAIDA.gravar(&[]);
            return 0;
        }
        let coords: &[f64] = fatia(coords_ptr, coords_len);
        let ring_starts: &[u32] = fatia(ring_starts_ptr, ring_starts_len);
        let poly_starts: &[u32] = fatia(poly_starts_ptr, poly_starts_len);
        let item_starts: &[u32] = fatia(item_starts_ptr, item_starts_len);
        let depths: &[f64] = fatia(depths_ptr, n_items as u32);
        let ranks: &[u32] = fatia(ranks_ptr, n_items as u32);
        let flags: &[u8] = fatia(flags_ptr, n_items as u32);
        let cotas: &[f64] = fatia(cotas_ptr, (n_items * 2) as u32);
        let planes: &[f64] = fatia(planes_ptr, (n_items * 3) as u32);

        if poly_starts.is_empty() || ring_starts.is_empty() {
            SAIDA.gravar(&vec![Vec::new(); n_items]);
            return 0;
        }
        let n_polys = poly_starts.len() - 1;
        let mut itens: Vec<ItemEntrada> = Vec::with_capacity(n_items);
        for i in 0..n_items {
            let p0 = item_starts[i] as usize;
            let p1 = item_starts[i + 1] as usize;
            if p1 < p0 || p1 > n_polys {
                return ERRO_ENTRADA;
            }
            let (polys, bf) = match decodificar_multi(coords, ring_starts, poly_starts, p0, p1) {
                Ok(x) => x,
                Err(code) => return code,
            };
            let fl = flags[i];
            let passive = (fl & 1) != 0;
            let cota = if (fl & 2) != 0 {
                Some((cotas[i * 2], cotas[i * 2 + 1], (fl & 4) != 0))
            } else {
                None
            };
            let plane = if (fl & 8) != 0 {
                Some(Plano { c: planes[i * 3], a: planes[i * 3 + 1], b: planes[i * 3 + 2] })
            } else {
                None
            };
            itens.push(ItemEntrada {
                polys,
                box_f: bf,
                depth: depths[i],
                rank: ranks[i],
                passive,
                cota,
                plane,
            });
        }
        match resolver_visiveis(itens) {
            Ok(res) => {
                SAIDA.gravar(&res);
                0
            }
            Err(code) => code,
        }
    }
}

/// Une N grupos independentes de multipolígonos em uma única chamada Wasm.
/// Layout: `group_starts` aponta para intervalos em `op_starts`, que aponta para `poly_starts`.
#[no_mangle]
pub extern "C" fn secao_oc_unir_grupos(
    coords_ptr: u32, coords_len: u32,
    ring_starts_ptr: u32, ring_starts_len: u32,
    poly_starts_ptr: u32, poly_starts_len: u32,
    op_starts_ptr: u32, op_starts_len: u32,
    group_starts_ptr: u32, group_starts_len: u32,
) -> u32 {
    unsafe {
        if group_starts_len == 0 {
            SAIDA.gravar(&[]);
            return 0;
        }
        let coords: &[f64] = fatia(coords_ptr, coords_len);
        let ring_starts: &[u32] = fatia(ring_starts_ptr, ring_starts_len);
        let poly_starts: &[u32] = fatia(poly_starts_ptr, poly_starts_len);
        let op_starts: &[u32] = fatia(op_starts_ptr, op_starts_len);
        let group_starts: &[u32] = fatia(group_starts_ptr, group_starts_len);

        let n_grupos = group_starts.len() - 1;
        let n_ops = op_starts.len().saturating_sub(1);
        let n_polys = poly_starts.len().saturating_sub(1);
        let mut saida: Vec<MultiI> = Vec::with_capacity(n_grupos);
        for g in 0..n_grupos {
            let o0 = group_starts[g] as usize;
            let o1 = group_starts[g + 1] as usize;
            if o1 < o0 || o1 > n_ops {
                return ERRO_ENTRADA;
            }
            let mut partes: Vec<MultiI> = Vec::with_capacity(o1 - o0);
            for o in o0..o1 {
                let p0 = op_starts[o] as usize;
                let p1 = op_starts[o + 1] as usize;
                if p1 < p0 || p1 > n_polys {
                    return ERRO_ENTRADA;
                }
                match decodificar_multi(coords, ring_starts, poly_starts, p0, p1) {
                    Ok((m, _)) => {
                        if !m.is_empty() {
                            partes.push(m);
                        }
                    }
                    Err(code) => return code,
                }
            }
            saida.push(uniao_em_lote_int(&partes));
        }
        SAIDA.gravar(&saida);
        0
    }
}

#[cfg(test)]
mod testes {
    use super::*;

    fn retangulo(x0: f64, y0: f64, x1: f64, y1: f64) -> (MultiI, BoxF) {
        let mut r = vec![
            Pt::new(quantizar_i64(x0).unwrap(), quantizar_i64(y0).unwrap()),
            Pt::new(quantizar_i64(x1).unwrap(), quantizar_i64(y0).unwrap()),
            Pt::new(quantizar_i64(x1).unwrap(), quantizar_i64(y1).unwrap()),
            Pt::new(quantizar_i64(x0).unwrap(), quantizar_i64(y1).unwrap()),
        ];
        normalizar_anel_int(&mut r, true);
        (vec![vec![r]], BoxF { min_x: x0, min_y: y0, max_x: x1, max_y: y1 })
    }

    #[test]
    fn oclusao_simples_subtrai_frente_de_tras() {
        let (f_m, f_b) = retangulo(0.0, 0.0, 2.0, 2.0);
        let (t_m, t_b) = retangulo(1.0, 0.0, 3.0, 2.0);
        let res = resolver_visiveis(vec![
            ItemEntrada { polys: t_m, box_f: t_b, depth: 2.0, rank: 2, passive: false, cota: None, plane: None },
            ItemEntrada { polys: f_m, box_f: f_b, depth: 1.0, rank: 2, passive: false, cota: None, plane: None },
        ]).unwrap();
        let (a_tras, _) = area_e_perimetro_int(&res[0]);
        let (a_frente, _) = area_e_perimetro_int(&res[1]);
        assert!((a_tras - 2.0).abs() < 1e-6, "a_tras={a_tras}");
        assert!((a_frente - 4.0).abs() < 1e-6, "a_frente={a_frente}");
    }

    #[test]
    fn cota_parede_contida_no_piso_aparece_inteira() {
        let (piso_m, piso_b) = retangulo(0.0, 0.0, 5.0, 3.0);
        let (par_m, par_b) = retangulo(1.0, 0.5, 2.0, 2.5);
        let res = resolver_visiveis(vec![
            ItemEntrada { polys: piso_m, box_f: piso_b, depth: 0.0, rank: 0, passive: false, cota: Some((0.0, 3.0, false)), plane: None },
            ItemEntrada { polys: par_m, box_f: par_b, depth: 0.0, rank: 0, passive: false, cota: Some((0.5, 2.5, true)), plane: None },
        ]).unwrap();
        let (a_piso, _) = area_e_perimetro_int(&res[0]);
        let (a_par, _) = area_e_perimetro_int(&res[1]);
        assert!((a_par - 2.0).abs() < 1e-6, "a_par={a_par}");
        assert!((a_piso - 13.0).abs() < 1e-6, "a_piso={a_piso}");
    }

    #[test]
    fn passive_nao_oculta_quem_esta_atras() {
        let (f_m, f_b) = retangulo(0.0, 0.0, 2.0, 2.0);
        let (t_m, t_b) = retangulo(0.0, 0.0, 2.0, 2.0);
        let res = resolver_visiveis(vec![
            ItemEntrada { polys: f_m, box_f: f_b, depth: 1.0, rank: 2, passive: true, cota: None, plane: None },
            ItemEntrada { polys: t_m, box_f: t_b, depth: 2.0, rank: 2, passive: false, cota: None, plane: None },
        ]).unwrap();
        let (a_f, _) = area_e_perimetro_int(&res[0]);
        let (a_t, _) = area_e_perimetro_int(&res[1]);
        assert!((a_f - 4.0).abs() < 1e-6);
        assert!((a_t - 4.0).abs() < 1e-6);
    }

    #[test]
    fn plano_inclinado_cobre_somente_onde_mais_perto() {
        // Item 0: plano inclinado depth(t,z) = t (0 em t=0, 4 em t=4)
        // Item 1: plano constante depth = 2
        // Esperado: para t in [0,2], item 0 cobre item 1; para t in [2,4], item 1 cobre item 0.
        let (m0, b0) = retangulo(0.0, 0.0, 4.0, 2.0);
        let (m1, b1) = retangulo(0.0, 0.0, 4.0, 2.0);
        let res = resolver_visiveis(vec![
            ItemEntrada { polys: m0, box_f: b0, depth: 0.0, rank: 2, passive: false, cota: None, plane: Some(Plano { c: 0.0, a: 1.0, b: 0.0 }) },
            ItemEntrada { polys: m1, box_f: b1, depth: 2.0, rank: 2, passive: false, cota: None, plane: None },
        ]).unwrap();
        let (a0, _) = area_e_perimetro_int(&res[0]);
        let (a1, _) = area_e_perimetro_int(&res[1]);
        assert!((a0 - 4.0).abs() < 1e-4, "a0={a0}");
        assert!((a1 - 4.0).abs() < 1e-4, "a1={a1}");
    }

    #[test]
    fn uniao_em_lote_combina_adjacentes_e_separa_disjuntos() {
        let (a, _) = retangulo(0.0, 0.0, 1.0, 1.0);
        let (b, _) = retangulo(1.0, 0.0, 2.0, 1.0);
        let (c, _) = retangulo(5.0, 0.0, 6.0, 1.0);
        let u = uniao_em_lote_int(&[a, b, c]);
        assert_eq!(u.len(), 2);
        let (area, _) = area_e_perimetro_int(&u);
        assert!((area - 3.0).abs() < 1e-6, "area={area}");
    }
}
