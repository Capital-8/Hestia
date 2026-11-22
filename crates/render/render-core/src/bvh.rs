//! BVH2 em CPU: build por SAH com bins e interseção de raio de referência.
//!
//! Estrutura de dados e build que o traversal em WGSL da E7 vai consumir, mais uma
//! interseção em CPU que serve de oráculo para os testes de traversal/sombra RT
//! (`SPEC-GI-RT-SOMBRAS §3.2`/§7.1/§7.2). Módulo **puro**: sem GPU, rede, thread ou
//! aleatoriedade; o build é determinístico e particiona de forma estável.
//!
//! Layout (uma `Aabb` por filho dentro do nó, como no BVH2 da spec):
//! - cada `BvhNode` tem dois slots de filho; o pai já testa as duas caixas;
//! - `count > 0` ⇒ folha: `child` é o índice da 1ª entrada em [`Bvh::tri_order`] e
//!   `count` é a quantidade de triângulos (1..=[`LEAF_MAX_TRIANGLES`]);
//! - `count == 0` ⇒ filho interno: `child` é o índice em [`Bvh::nodes`].
//!
//! Convenção do filho direito ausente (necessária porque a raiz de um único triângulo
//! também gera um nó, agora com duas folhas): `right_count == 0`, `right_child == 0` e
//! `right` vazio significam “sem filho direito”. Nenhum nó aponta para a raiz
//! (`nodes[0]`), então `right_child == 0` é um sentinela livre; o build divide uma
//! sequência pequena na raiz ao meio (a metade esquerda fica com o resto ímpar).

/// Máximo de triângulos por folha.
// spec: SPEC-GI-RT-SOMBRAS §3.2 — folhas pequenas no BVH2 de SWRT.
pub const LEAF_MAX_TRIANGLES: u32 = 4;

/// Número de bins do SAH por eixo.
// spec: SPEC-GI-RT-SOMBRAS §3.2 — SAH com bins (16 por eixo) no build do BVH2.
pub const SAH_BINS: usize = 16;

/// `t_min` da interseção de referência, em unidades de mundo.
// spec: SPEC-GI-RT-SOMBRAS §7.2 — `t_min` positivo; a GPU soma `1e-4 + |p|·1e-6`, a
// referência em CPU usa o piso fixo `1e-6` (mesmo epsilon da força bruta dos testes).
const T_MIN: f32 = 1e-6;

/// Abaixo deste `det` o triângulo é tratado como degenerado/coplanar ao raio.
// fonte: Möller–Trumbore: `|det|` é o determinante do sistema baricêntrico; em `f32`
// `1e-9` corta triângulos de área ~0 sem rejeitar triângulos válidos da cena.
const DET_EPSILON: f32 = 1e-9;

/// Pisos usados ao inverter componentes da direção no teste de slab.
// spec: SPEC-GI-RT-SOMBRAS §3.2 — `invDir` protegido (`|d| < 1e-5` vira `1e-5` com o
// sinal de `d`, logo o inverso é finito), evitando `0·∞ = NaN` no slab.
const SLAB_DIR_EPSILON: f32 = 1e-5;

/// Folga de contenção usada pelo [`Bvh::validate`].
// fonte: ficha W1-D — as caixas são uniões de caixas de triângulo; `1e-6` tolera o
// arredondamento da união em `f32` sem mascarar erro de build.
const VALIDATE_SLACK: f32 = 1e-6;

/// Caixa alinhada aos eixos. A caixa vazia tem `min = +∞` e `max = -∞`.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Aabb {
    pub min: [f32; 3],
    pub max: [f32; 3],
}

impl Aabb {
    /// Caixa vazia (identidade da união).
    #[must_use]
    pub fn empty() -> Aabb {
        Aabb {
            min: [f32::INFINITY; 3],
            max: [f32::NEG_INFINITY; 3],
        }
    }

    /// Menor caixa que contém `self` e `o`.
    #[must_use]
    pub fn union(&self, o: &Aabb) -> Aabb {
        Aabb {
            min: [self.min[0].min(o.min[0]), self.min[1].min(o.min[1]), self.min[2].min(o.min[2])],
            max: [self.max[0].max(o.max[0]), self.max[1].max(o.max[1]), self.max[2].max(o.max[2])],
        }
    }

    /// Área de superfície (`2·(dx·dy + dy·dz + dz·dx)`); a caixa vazia tem área 0.
    #[must_use]
    pub fn surface_area(&self) -> f32 {
        let dx = (self.max[0] - self.min[0]).max(0.0);
        let dy = (self.max[1] - self.min[1]).max(0.0);
        let dz = (self.max[2] - self.min[2]).max(0.0);
        2.0 * (dx * dy + dy * dz + dz * dx)
    }

    /// Contenção exata. A caixa vazia é subconjunto de qualquer caixa (por vacuidade).
    #[must_use]
    pub fn contains(&self, o: &Aabb) -> bool {
        self.min.iter().zip(o.min.iter()).all(|(a, b)| a <= b) && self.max.iter().zip(o.max.iter()).all(|(a, b)| a >= b)
    }

    fn is_empty(&self) -> bool {
        self.min[0] > self.max[0] || self.min[1] > self.max[1] || self.min[2] > self.max[2]
    }
}

/// Nó BVH2 com as duas caixas dos filhos dentro dele.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct BvhNode {
    pub left: Aabb,
    pub right: Aabb,
    /// Nó interno: índice em `nodes`; folha: índice da 1ª entrada em `tri_order`.
    pub left_child: u32,
    /// Nó interno: índice em `nodes`; folha: índice da 1ª entrada em `tri_order`.
    pub right_child: u32,
    /// 0 = filho interno; > 0 = folha com essa quantidade de triângulos.
    pub left_count: u32,
    /// 0 = filho interno; > 0 = folha com essa quantidade de triângulos.
    pub right_count: u32,
}

/// BVH construído. `tri_order` guarda ids de triângulo (índice na lista de índices ÷ 3).
#[derive(Debug, Clone, PartialEq)]
pub struct Bvh {
    pub nodes: Vec<BvhNode>,
    pub tri_order: Vec<u32>,
    pub bounds: Aabb,
}

/// Interseção mais próxima: `t` no raio, triângulo e baricêntricas do vértice 1 (`u`)
/// e do vértice 2 (`v`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Hit {
    pub t: f32,
    pub tri: u32,
    pub u: f32,
    pub v: f32,
}

/// Erros do build.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BvhError {
    /// Lista de índices vazia (sem triângulos).
    Empty,
    /// Lista de índices não múltipla de 3 ou índice fora de `positions`.
    BadIndex(String),
}

/// Triângulo pré-computado para o build.
#[derive(Clone, Copy)]
struct TriInfo {
    bounds: Aabb,
    centroid: [f32; 3],
}

/// Referência a um filho durante o build (antes de virar um dos slots do nó).
#[derive(Clone, Copy)]
struct ChildRef {
    /// Folha: 1ª entrada em `tri_order`; interno: índice em `nodes`.
    first: u32,
    /// Folha: quantidade de triângulos; interno: 0.
    count: u32,
    bounds: Aabb,
}

struct Builder {
    tris: Vec<TriInfo>,
    tri_order: Vec<u32>,
    nodes: Vec<BvhNode>,
}

impl Builder {
    fn alloc_node(&mut self) -> u32 {
        let index = self.nodes.len() as u32;
        self.nodes.push(BvhNode {
            left: Aabb::empty(),
            right: Aabb::empty(),
            left_child: 0,
            right_child: 0,
            left_count: 0,
            right_count: 0,
        });
        index
    }

    /// Constrói a raiz. Uma sequência de até `LEAF_MAX_TRIANGLES` na raiz também vira
    /// nó, com duas folhas (metades, esquerda com o resto ímpar).
    fn build_root(&mut self) -> Aabb {
        let root = self.alloc_node();
        let len = self.tri_order.len();
        let mid = if len <= LEAF_MAX_TRIANGLES as usize {
            len.div_ceil(2)
        } else {
            self.partition_sah(0, len)
        };
        let left = self.build_child(0, mid);
        let right = if mid < len {
            self.build_child(mid, len)
        } else {
            ChildRef {
                first: 0,
                count: 0,
                bounds: Aabb::empty(),
            }
        };
        let bounds = left.bounds.union(&right.bounds);
        self.nodes[root as usize] = BvhNode {
            left: left.bounds,
            right: right.bounds,
            left_child: left.first,
            right_child: right.first,
            left_count: left.count,
            right_count: right.count,
        };
        bounds
    }

    /// Constrói o filho que cobre `tri_order[start..end]` (`start < end`).
    fn build_child(&mut self, start: usize, end: usize) -> ChildRef {
        let count = end - start;
        if count <= LEAF_MAX_TRIANGLES as usize {
            let mut bounds = Aabb::empty();
            for &tri in &self.tri_order[start..end] {
                bounds = bounds.union(&self.tris[tri as usize].bounds);
            }
            return ChildRef {
                first: start as u32,
                count: count as u32,
                bounds,
            };
        }

        let node = self.alloc_node();
        let mid = self.partition_sah(start, end);
        let left = self.build_child(start, mid);
        let right = self.build_child(mid, end);
        let bounds = left.bounds.union(&right.bounds);
        self.nodes[node as usize] = BvhNode {
            left: left.bounds,
            right: right.bounds,
            left_child: left.first,
            right_child: right.first,
            left_count: left.count,
            right_count: right.count,
        };
        ChildRef { first: node, count: 0, bounds }
    }

    /// Particiona `tri_order[start..end]` pelo melhor corte de 16 bins (SAH) sobre o
    /// eixo de maior extensão dos centroides e devolve o início da metade direita.
    ///
    /// O particionamento é estável e o desempate é o menor bin, então o resultado é
    /// reproduzível bit a bit. Se o SAH degenera, divide ao meio pela ordem dos ids.
    fn partition_sah(&mut self, start: usize, end: usize) -> usize {
        let count = end - start;
        let half = start + count / 2;

        let mut cmin = [f32::INFINITY; 3];
        let mut cmax = [f32::NEG_INFINITY; 3];
        for &tri in &self.tri_order[start..end] {
            let c = self.tris[tri as usize].centroid;
            cmin[0] = cmin[0].min(c[0]);
            cmin[1] = cmin[1].min(c[1]);
            cmin[2] = cmin[2].min(c[2]);
            cmax[0] = cmax[0].max(c[0]);
            cmax[1] = cmax[1].max(c[1]);
            cmax[2] = cmax[2].max(c[2]);
        }

        let ex = cmax[0] - cmin[0];
        let ey = cmax[1] - cmin[1];
        let ez = cmax[2] - cmin[2];
        // Empate de eixo: x, depois y, depois z.
        let (axis, extent) = if ex >= ey && ex >= ez {
            (0, ex)
        } else if ey >= ez {
            (1, ey)
        } else {
            (2, ez)
        };
        if !extent.is_finite() || extent <= 0.0 {
            return half;
        }
        let inv_extent = SAH_BINS as f32 / extent;

        let mut bin_bounds = [Aabb::empty(); SAH_BINS];
        let mut bin_count = [0u32; SAH_BINS];
        let mut total = Aabb::empty();
        for &tri in &self.tri_order[start..end] {
            let info = &self.tris[tri as usize];
            let bin = sah_bin(info.centroid[axis], cmin[axis], inv_extent);
            bin_bounds[bin] = bin_bounds[bin].union(&info.bounds);
            bin_count[bin] += 1;
            total = total.union(&info.bounds);
        }
        let parent_area = total.surface_area();

        let mut left_area = [0.0f32; SAH_BINS];
        let mut left_count = [0u32; SAH_BINS];
        let mut acc = Aabb::empty();
        let mut acc_count = 0u32;
        for bin in 0..SAH_BINS {
            acc = acc.union(&bin_bounds[bin]);
            acc_count += bin_count[bin];
            left_area[bin] = acc.surface_area();
            left_count[bin] = acc_count;
        }

        let mut right_area = [0.0f32; SAH_BINS];
        let mut right_count = [0u32; SAH_BINS];
        let mut acc = Aabb::empty();
        let mut acc_count = 0u32;
        for bin in (0..SAH_BINS).rev() {
            acc = acc.union(&bin_bounds[bin]);
            acc_count += bin_count[bin];
            right_area[bin] = acc.surface_area();
            right_count[bin] = acc_count;
        }

        // Custo de travessia 1 + custo de interseção 1; empate fica no menor bin.
        let mut best: Option<(usize, f32)> = None;
        if parent_area > 0.0 {
            for bin in 0..SAH_BINS - 1 {
                let nl = left_count[bin];
                let nr = right_count[bin + 1];
                if nl == 0 || nr == 0 {
                    continue;
                }
                let cost = 1.0 + (left_area[bin] * nl as f32 + right_area[bin + 1] * nr as f32) / parent_area;
                if best.is_none_or(|(_, best_cost)| cost < best_cost) {
                    best = Some((bin, cost));
                }
            }
        }
        let Some((split_bin, _)) = best else {
            return half;
        };

        let mut left = Vec::with_capacity(count);
        let mut right = Vec::with_capacity(count);
        for &tri in &self.tri_order[start..end] {
            let bin = sah_bin(self.tris[tri as usize].centroid[axis], cmin[axis], inv_extent);
            if bin <= split_bin {
                left.push(tri);
            } else {
                right.push(tri);
            }
        }
        if left.is_empty() || right.is_empty() {
            return half;
        }

        let mid = start + left.len();
        self.tri_order[start..mid].copy_from_slice(&left);
        self.tri_order[mid..end].copy_from_slice(&right);
        mid
    }
}

fn sah_bin(centroid: f32, min: f32, inv_extent: f32) -> usize {
    let bin = ((centroid - min) * inv_extent) as usize;
    bin.min(SAH_BINS - 1)
}

fn triangle_info(positions: &[[f32; 3]], indices: &[u32], tri: usize) -> TriInfo {
    let base = tri * 3;
    let p0 = positions[indices[base] as usize];
    let p1 = positions[indices[base + 1] as usize];
    let p2 = positions[indices[base + 2] as usize];
    TriInfo {
        bounds: Aabb {
            min: [p0[0].min(p1[0]).min(p2[0]), p0[1].min(p1[1]).min(p2[1]), p0[2].min(p1[2]).min(p2[2])],
            max: [p0[0].max(p1[0]).max(p2[0]), p0[1].max(p1[1]).max(p2[1]), p0[2].max(p1[2]).max(p2[2])],
        },
        centroid: [(p0[0] + p1[0] + p2[0]) / 3.0, (p0[1] + p1[1] + p2[1]) / 3.0, (p0[2] + p1[2] + p2[2]) / 3.0],
    }
}

impl Bvh {
    /// Constrói o BVH2 sobre a lista de triângulos (`indices` em grupos de 3).
    ///
    /// Lista vazia ⇒ [`BvhError::Empty`]; comprimento não múltiplo de 3 ou índice fora
    /// de `positions` ⇒ [`BvhError::BadIndex`].
    pub fn build(positions: &[[f32; 3]], indices: &[u32]) -> Result<Bvh, BvhError> {
        if indices.is_empty() {
            return Err(BvhError::Empty);
        }
        if !indices.len().is_multiple_of(3) {
            return Err(BvhError::BadIndex(format!(
                "lista de índices com {} entradas não é múltipla de 3",
                indices.len()
            )));
        }
        for (i, &index) in indices.iter().enumerate() {
            if index as usize >= positions.len() {
                return Err(BvhError::BadIndex(format!("índice {index} na entrada {i} fora de 0..{}", positions.len())));
            }
        }

        let tri_count = indices.len() / 3;
        let tris = (0..tri_count).map(|tri| triangle_info(positions, indices, tri)).collect();
        let mut builder = Builder {
            tris,
            tri_order: (0..tri_count as u32).collect(),
            nodes: Vec::new(),
        };
        let bounds = builder.build_root();
        Ok(Bvh {
            nodes: builder.nodes,
            tri_order: builder.tri_order,
            bounds,
        })
    }

    /// Interseção mais próxima de um raio (`t ∈ (1e-6, t_max]`).
    ///
    /// Travessia com pilha explícita e Möller–Trumbore de dois lados; em empate exato de
    /// `t`, vence o menor id de triângulo. `positions`/`indices` devem ser as mesmas
    /// listas passadas a [`Bvh::build`].
    #[must_use]
    pub fn intersect(&self, positions: &[[f32; 3]], indices: &[u32], origin: [f32; 3], dir: [f32; 3], t_max: f32) -> Option<Hit> {
        if self.nodes.is_empty() {
            return None;
        }
        let inv_dir = [inverse_dir(dir[0]), inverse_dir(dir[1]), inverse_dir(dir[2])];

        // Entrada: (índice, contagem). Contagem > 0 é folha e o índice é offset em
        // `tri_order`; contagem 0 é nó interno.
        let mut stack: Vec<(u32, u32)> = Vec::with_capacity(64);
        stack.push((0, 0));
        let mut best: Option<Hit> = None;

        while let Some((index, count)) = stack.pop() {
            let limit = best.map_or(t_max, |hit| hit.t);

            if count > 0 {
                let start = index as usize;
                let end = start + count as usize;
                for &tri in &self.tri_order[start..end] {
                    let Some((t, u, v)) = triangle_hit(positions, indices, tri, origin, dir, limit) else {
                        continue;
                    };
                    let replace = match best {
                        None => true,
                        Some(hit) => t < hit.t || (t == hit.t && tri < hit.tri),
                    };
                    if replace {
                        best = Some(Hit { t, tri, u, v });
                    }
                }
                continue;
            }

            let Some(node) = self.nodes.get(index as usize) else {
                continue;
            };
            let left_near = slab_hit(&node.left, origin, inv_dir, limit);
            let right_absent = node.right_count == 0 && node.right_child == 0;
            let right_near = if right_absent { None } else { slab_hit(&node.right, origin, inv_dir, limit) };

            let mut candidates = [(0u32, 0u32, 0.0f32); 2];
            let mut candidate_count = 0usize;
            if let Some(near) = left_near {
                candidates[candidate_count] = (node.left_child, node.left_count, near);
                candidate_count += 1;
            }
            if let Some(near) = right_near {
                candidates[candidate_count] = (node.right_child, node.right_count, near);
                candidate_count += 1;
            }
            // Empilha o mais distante primeiro para entrar no mais próximo primeiro.
            if candidate_count == 2 && candidates[0].2 > candidates[1].2 {
                candidates.swap(0, 1);
            }
            for &(child, child_count, _) in candidates[..candidate_count].iter().rev() {
                stack.push((child, child_count));
            }
        }

        best
    }

    /// Verifica as invariantes estruturais do build.
    ///
    /// (a) `tri_order` é uma permutação dos triângulos; (b) cada caixa de nó contém as
    /// caixas dos filhos/triângulos (folga de 1e-6); (c) folhas têm 1..=`LEAF_MAX_TRIANGLES`;
    /// (d) índices de filho dentro de `nodes`; (e) sem ciclos.
    pub fn validate(&self, positions: &[[f32; 3]], indices: &[u32]) -> Result<(), String> {
        if !indices.len().is_multiple_of(3) {
            return Err(format!("lista de índices com {} entradas não é múltipla de 3", indices.len()));
        }
        for (i, &index) in indices.iter().enumerate() {
            if index as usize >= positions.len() {
                return Err(format!("índice {index} na entrada {i} fora de 0..{}", positions.len()));
            }
        }
        if self.nodes.is_empty() {
            return Err("BVH sem nós".to_string());
        }

        let tri_count = indices.len() / 3;
        let mut seen = vec![false; tri_count];
        for (pos, &tri) in self.tri_order.iter().enumerate() {
            let tri = tri as usize;
            if tri >= tri_count {
                return Err(format!("tri_order[{pos}] = {tri} fora de 0..{tri_count}"));
            }
            if seen[tri] {
                return Err(format!("triângulo {tri} repetido em tri_order"));
            }
            seen[tri] = true;
        }
        for (tri, &present) in seen.iter().enumerate() {
            if !present {
                return Err(format!("triângulo {tri} ausente de tri_order"));
            }
        }

        for (node_index, node) in self.nodes.iter().enumerate() {
            let slots = [
                ("esq", node.left_count, node.left_child, node.left),
                ("dir", node.right_count, node.right_child, node.right),
            ];
            for (side, count, child, bounds) in slots {
                if count > 0 {
                    if count > LEAF_MAX_TRIANGLES {
                        return Err(format!("nó {node_index} {side}: folha com {count} triângulos (> {LEAF_MAX_TRIANGLES})"));
                    }
                    let start = child as usize;
                    let end = start
                        .checked_add(count as usize)
                        .filter(|&end| end <= self.tri_order.len())
                        .ok_or_else(|| format!("nó {node_index} {side}: folha {start}+{count} fora de tri_order"))?;
                    for &tri in &self.tri_order[start..end] {
                        let tri_bounds = triangle_info(positions, indices, tri as usize).bounds;
                        if !contains_with_slack(&bounds, &tri_bounds) {
                            return Err(format!("nó {node_index} {side}: caixa não contém o triângulo {tri}"));
                        }
                    }
                } else if child == 0 {
                    if !bounds.is_empty() {
                        return Err(format!("nó {node_index} {side}: filho ausente com caixa não vazia"));
                    }
                } else {
                    let child_index = child as usize;
                    let Some(child_node) = self.nodes.get(child_index) else {
                        return Err(format!("nó {node_index} {side}: filho {child} fora de nodes"));
                    };
                    if !contains_with_slack(&bounds, &child_node.left) || !contains_with_slack(&bounds, &child_node.right) {
                        return Err(format!("nó {node_index} {side}: caixa não contém as caixas do filho {child}"));
                    }
                }
            }
        }

        // Ciclos: DFS iterativo com cores (0 branco, 1 cinza, 2 preto).
        let mut color = vec![0u8; self.nodes.len()];
        for start in 0..self.nodes.len() {
            if color[start] != 0 {
                continue;
            }
            color[start] = 1;
            let mut stack: Vec<(usize, u8)> = vec![(start, 0)];
            while let Some((node_index, phase)) = stack.pop() {
                match phase {
                    0 | 1 => {
                        let right = phase == 1;
                        stack.push((node_index, phase + 1));
                        if let Some(child) = internal_child(&self.nodes[node_index], right) {
                            let child = child as usize;
                            if child >= self.nodes.len() {
                                return Err(format!("nó {node_index}: filho {child} fora de nodes"));
                            }
                            match color[child] {
                                1 => return Err(format!("ciclo no nó {node_index} rumo ao filho {child}")),
                                0 => {
                                    color[child] = 1;
                                    stack.push((child, 0));
                                }
                                _ => {}
                            }
                        }
                    }
                    _ => color[node_index] = 2,
                }
            }
        }

        Ok(())
    }

    /// Altura da árvore em níveis (raiz = 1; BVH vazio = 0). Segue só filhos internos e
    /// ignora nós já visitados, então é seguro mesmo num `Bvh` construído à mão.
    #[must_use]
    pub fn depth(&self) -> u32 {
        if self.nodes.is_empty() {
            return 0;
        }
        let mut visited = vec![false; self.nodes.len()];
        let mut max_depth = 0;
        let mut stack = vec![(0u32, 1u32)];
        while let Some((index, depth)) = stack.pop() {
            let index = index as usize;
            if index >= self.nodes.len() || visited[index] {
                continue;
            }
            visited[index] = true;
            max_depth = max_depth.max(depth);
            let node = &self.nodes[index];
            if let Some(child) = internal_child(node, false) {
                stack.push((child, depth + 1));
            }
            if let Some(child) = internal_child(node, true) {
                stack.push((child, depth + 1));
            }
        }
        max_depth
    }
}

fn internal_child(node: &BvhNode, right: bool) -> Option<u32> {
    let (count, child) = if right {
        (node.right_count, node.right_child)
    } else {
        (node.left_count, node.left_child)
    };
    if count == 0 && child != 0 {
        Some(child)
    } else {
        None
    }
}

fn contains_with_slack(parent: &Aabb, child: &Aabb) -> bool {
    if child.is_empty() {
        return true;
    }
    if parent.is_empty() {
        return false;
    }
    parent.min.iter().zip(child.min.iter()).all(|(a, b)| *a <= *b + VALIDATE_SLACK)
        && parent.max.iter().zip(child.max.iter()).all(|(a, b)| *a >= *b - VALIDATE_SLACK)
}

fn inverse_dir(component: f32) -> f32 {
    if component.abs() < SLAB_DIR_EPSILON {
        1.0 / SLAB_DIR_EPSILON.copysign(component)
    } else {
        1.0 / component
    }
}

fn slab_hit(bounds: &Aabb, origin: [f32; 3], inv_dir: [f32; 3], t_limit: f32) -> Option<f32> {
    if bounds.is_empty() || t_limit <= 0.0 || t_limit.is_nan() {
        return None;
    }
    let mut t_near = 0.0f32;
    let mut t_far = t_limit;
    for axis in 0..3 {
        let t1 = (bounds.min[axis] - origin[axis]) * inv_dir[axis];
        let t2 = (bounds.max[axis] - origin[axis]) * inv_dir[axis];
        let (lo, hi) = if t1 <= t2 { (t1, t2) } else { (t2, t1) };
        t_near = t_near.max(lo);
        t_far = t_far.min(hi);
        if t_near > t_far {
            return None;
        }
    }
    Some(t_near)
}

fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

/// Möller–Trumbore de dois lados. Devolve `(t, u, v)` com `u` do vértice 1 e `v` do 2.
fn triangle_hit(positions: &[[f32; 3]], indices: &[u32], tri: u32, origin: [f32; 3], dir: [f32; 3], t_limit: f32) -> Option<(f32, f32, f32)> {
    let base = tri as usize * 3;
    let v0 = positions[indices[base] as usize];
    let v1 = positions[indices[base + 1] as usize];
    let v2 = positions[indices[base + 2] as usize];

    let edge1 = sub(v1, v0);
    let edge2 = sub(v2, v0);
    let pvec = cross(dir, edge2);
    let det = dot(edge1, pvec);
    if !det.is_finite() || det.abs() <= DET_EPSILON {
        return None;
    }
    let inv_det = 1.0 / det;

    let tvec = sub(origin, v0);
    let u = dot(tvec, pvec) * inv_det;
    if !(0.0..=1.0).contains(&u) {
        return None;
    }
    let qvec = cross(tvec, edge1);
    let v = dot(dir, qvec) * inv_det;
    if v < 0.0 || u + v > 1.0 {
        return None;
    }
    let t = dot(edge2, qvec) * inv_det;
    if t > T_MIN && t <= t_limit {
        Some((t, u, v))
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const T_MIN_TEST: f32 = 1e-6;
    const DET_EPSILON_TEST: f32 = 1e-9;

    fn unit_triangle(z: f32) -> (Vec<[f32; 3]>, Vec<u32>) {
        (vec![[0.0, 0.0, z], [1.0, 0.0, z], [0.0, 1.0, z]], vec![0, 1, 2])
    }

    fn grid_mesh(side: usize) -> (Vec<[f32; 3]>, Vec<u32>) {
        let mut positions = Vec::with_capacity((side + 1) * (side + 1));
        for y in 0..=side {
            for x in 0..=side {
                positions.push([x as f32, y as f32, 0.0]);
            }
        }
        let mut indices = Vec::with_capacity(side * side * 6);
        for y in 0..side {
            for x in 0..side {
                let v00 = (y * (side + 1) + x) as u32;
                let v10 = v00 + 1;
                let v01 = v00 + (side as u32 + 1);
                let v11 = v01 + 1;
                indices.extend_from_slice(&[v00, v10, v11, v00, v11, v01]);
            }
        }
        (positions, indices)
    }

    struct Lcg(u32);

    impl Lcg {
        fn next_u32(&mut self) -> u32 {
            self.0 = self.0.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            self.0
        }

        fn unit(&mut self) -> f32 {
            (self.next_u32() >> 8) as f32 * (1.0 / 16_777_216.0)
        }
    }

    /// Möller–Trumbore independente, com os mesmos epsilons literais da referência.
    fn moller(positions: &[[f32; 3]], indices: &[u32], tri: u32, origin: [f32; 3], dir: [f32; 3], t_max: f32) -> Option<f32> {
        let base = tri as usize * 3;
        let v0 = positions[indices[base] as usize];
        let v1 = positions[indices[base + 1] as usize];
        let v2 = positions[indices[base + 2] as usize];
        let e1 = [v1[0] - v0[0], v1[1] - v0[1], v1[2] - v0[2]];
        let e2 = [v2[0] - v0[0], v2[1] - v0[1], v2[2] - v0[2]];
        let p = [
            dir[1] * e2[2] - dir[2] * e2[1],
            dir[2] * e2[0] - dir[0] * e2[2],
            dir[0] * e2[1] - dir[1] * e2[0],
        ];
        let det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
        if !det.is_finite() || det.abs() <= DET_EPSILON_TEST {
            return None;
        }
        let inv_det = 1.0 / det;
        let s = [origin[0] - v0[0], origin[1] - v0[1], origin[2] - v0[2]];
        let u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) * inv_det;
        if !(0.0..=1.0).contains(&u) {
            return None;
        }
        let q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
        let v = (dir[0] * q[0] + dir[1] * q[1] + dir[2] * q[2]) * inv_det;
        if v < 0.0 || u + v > 1.0 {
            return None;
        }
        let t = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) * inv_det;
        if t > T_MIN_TEST && t <= t_max {
            Some(t)
        } else {
            None
        }
    }

    /// Força bruta: menor `t` e, em empate exato, menor id de triângulo.
    fn brute_force(positions: &[[f32; 3]], indices: &[u32], origin: [f32; 3], dir: [f32; 3], t_max: f32) -> Option<(f32, u32)> {
        let mut best: Option<(f32, u32)> = None;
        for tri in 0..(indices.len() / 3) as u32 {
            let Some(t) = moller(positions, indices, tri, origin, dir, t_max) else {
                continue;
            };
            let replace = match best {
                None => true,
                Some((best_t, best_tri)) => t < best_t || (t == best_t && tri < best_tri),
            };
            if replace {
                best = Some((t, tri));
            }
        }
        best
    }

    #[test]
    fn aabb_vazio_une_e_area() {
        let empty = Aabb::empty();
        assert_eq!(empty.surface_area(), 0.0);
        let b = Aabb {
            min: [0.0, 0.0, 0.0],
            max: [2.0, 3.0, 4.0],
        };
        assert_eq!(empty.union(&b), b);
        assert_eq!(b.surface_area(), 52.0);
        assert!(b.contains(&Aabb {
            min: [1.0, 1.0, 1.0],
            max: [1.5, 2.0, 3.0]
        }));
        assert!(!b.contains(&Aabb {
            min: [1.0, 1.0, 1.0],
            max: [1.5, 2.0, 4.5]
        }));
        assert!(b.contains(&empty));
    }

    #[test]
    fn um_triangulo_acerta_e_erros_de_raio() {
        let (positions, indices) = unit_triangle(0.0);
        let bvh = Bvh::build(&positions, &indices).expect("build");
        bvh.validate(&positions, &indices).expect("validate");
        assert_eq!(bvh.nodes.len(), 1);
        assert_eq!(bvh.depth(), 1);

        let hit = bvh.intersect(&positions, &indices, [0.25, 0.25, 1.0], [0.0, 0.0, -1.0], 10.0);
        let hit = hit.expect("acerta o triângulo");
        assert!((hit.t - 1.0).abs() <= 1e-6);
        assert_eq!(hit.tri, 0);
        assert!((hit.u - 0.25).abs() <= 1e-6);
        assert!((hit.v - 0.25).abs() <= 1e-6);

        assert_eq!(bvh.intersect(&positions, &indices, [2.0, 2.0, 1.0], [0.0, 0.0, -1.0], 10.0), None);
        assert_eq!(bvh.intersect(&positions, &indices, [0.0, 0.0, 1.0], [1.0, 0.0, 0.0], 10.0), None);
        assert_eq!(bvh.intersect(&positions, &indices, [0.25, 0.25, 1.0], [0.0, 0.0, -1.0], 0.5), None);
    }

    #[test]
    fn dois_triangulos_em_z_pega_o_mais_proximo() {
        let mut positions = vec![[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
        positions.extend_from_slice(&[[0.0, 0.0, -2.0], [1.0, 0.0, -2.0], [0.0, 1.0, -2.0]]);
        let indices = vec![0, 1, 2, 3, 4, 5];
        let bvh = Bvh::build(&positions, &indices).expect("build");
        bvh.validate(&positions, &indices).expect("validate");

        let from_top = bvh
            .intersect(&positions, &indices, [0.25, 0.25, 1.0], [0.0, 0.0, -1.0], 10.0)
            .expect("atinge z=0");
        assert!((from_top.t - 1.0).abs() <= 1e-6);
        assert_eq!(from_top.tri, 0);

        let from_bottom = bvh
            .intersect(&positions, &indices, [0.25, 0.25, -3.0], [0.0, 0.0, 1.0], 10.0)
            .expect("atinge z=-2");
        assert!((from_bottom.t - 1.0).abs() <= 1e-6);
        assert_eq!(from_bottom.tri, 1);
    }

    #[test]
    fn empate_de_t_escolhe_o_menor_tri() {
        // Dois triângulos idênticos: o hit tem exatamente o mesmo t; vence o id 0.
        let indices = vec![0, 1, 2, 0, 1, 2];
        let (positions, _) = unit_triangle(0.0);
        let bvh = Bvh::build(&positions, &indices).expect("build");
        let hit = bvh.intersect(&positions, &indices, [0.25, 0.25, 1.0], [0.0, 0.0, -1.0], 10.0).expect("acerta");
        assert_eq!(hit.tri, 0);
        assert!((hit.t - 1.0).abs() <= 1e-6);
    }

    #[test]
    fn grade_20x20_bate_com_forca_bruta() {
        let (positions, indices) = grid_mesh(20);
        assert_eq!(indices.len(), 800 * 3);
        let bvh = Bvh::build(&positions, &indices).expect("build");
        bvh.validate(&positions, &indices).expect("validate");
        assert!(bvh.depth() <= 32, "profundidade {}", bvh.depth());
        for node in &bvh.nodes {
            assert!(node.left_count <= LEAF_MAX_TRIANGLES);
            assert!(node.right_count <= LEAF_MAX_TRIANGLES);
        }

        let mut lcg = Lcg(12_345);
        let mut hits = 0u32;
        for _ in 0..200 {
            let ox = -1.0 + 22.0 * lcg.unit();
            let oy = -1.0 + 22.0 * lcg.unit();
            let oz = if lcg.next_u32() & 1 == 0 { 2.0 } else { 3.0 };
            let dx = (lcg.unit() - 0.5) * 0.002;
            let dy = (lcg.unit() - 0.5) * 0.002;
            let origin = [ox, oy, oz];
            let dir = [dx, dy, -1.0];

            let got = bvh.intersect(&positions, &indices, origin, dir, 100.0);
            let want = brute_force(&positions, &indices, origin, dir, 100.0);
            match (got, want) {
                (None, None) => {}
                (Some(hit), Some((t, tri))) => {
                    hits += 1;
                    assert!((hit.t - t).abs() <= 1e-5, "t {} vs {}", hit.t, t);
                    assert_eq!(hit.tri, tri, "origem {origin:?} dir {dir:?}");
                }
                (got, want) => panic!("divergência: origem {origin:?} dir {dir:?}; bvh {got:?} bruto {want:?}"),
            }
        }
        assert!(hits >= 100, "poucos raios acertaram: {hits}");
    }

    #[test]
    fn build_e_deterministico() {
        let (positions, indices) = grid_mesh(20);
        let a = Bvh::build(&positions, &indices).expect("build A");
        let b = Bvh::build(&positions, &indices).expect("build B");
        assert_eq!(a, b);
        assert_eq!(a.tri_order.len(), 800);
        assert_eq!(a.tri_order.iter().copied().collect::<std::collections::BTreeSet<_>>().len(), 800);
    }

    #[test]
    fn erros_de_build() {
        assert!(matches!(Bvh::build(&[], &[]), Err(BvhError::Empty)));

        let positions = [[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0]];
        assert!(matches!(Bvh::build(&positions, &[0, 1, 5]), Err(BvhError::BadIndex(_))));
        assert!(matches!(Bvh::build(&positions, &[0, 1, 2, 0]), Err(BvhError::BadIndex(_))));
    }
}
