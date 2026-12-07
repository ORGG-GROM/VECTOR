use rayon::prelude::*;
use std::sync::atomic::{AtomicUsize, Ordering};
// Hierarchy-preserving component extraction and bounded-error tactical mesh generation.
use glam::{Mat4, Vec3};
use serde_json::{Value, json};
use std::{collections::HashMap, fs, path::Path};
type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;
fn excluded_component_type(kind: &str) -> bool {
    kind == "WeaponDefensive"
}
struct Node {
    name: String,
    world: Mat4,
    parent: Option<usize>,
    path: Vec<String>,
}
fn visit(
    n: gltf::Node,
    parent: Option<usize>,
    world: Mat4,
    path: Vec<String>,
    nodes: &mut HashMap<usize, Node>,
) {
    let m = world * Mat4::from_cols_array_2d(&n.transform().matrix());
    let mut p = path;
    p.push(n.name().unwrap_or("unnamed").into());
    nodes.insert(
        n.index(),
        Node {
            name: n.name().unwrap_or("").into(),
            world: m,
            parent,
            path: p.clone(),
        },
    );
    for c in n.children() {
        visit(c, Some(n.index()), m, p.clone(), nodes)
    }
}
fn vec(v: Vec3) -> [f32; 3] {
    v.to_array()
}
fn components(
    n: &Value,
    prefix: &str,
    doc: &gltf::Gltf,
    nodes: &HashMap<usize, Node>,
    build: &str,
    result: &mut Vec<Value>,
    unresolved: &mut Vec<Value>,
) {
    let class = n["class"].as_str().unwrap_or("");
    let port = n["port"].as_str().unwrap_or("");
    let id = if prefix.is_empty() {
        port.to_string()
    } else {
        format!("{prefix}/{port}")
    };
    let cs = n["record"]["_RecordValue_"]["Components"].as_array();
    let attach = cs.and_then(|cs| cs.iter().find_map(|c| c.get("AttachDef")));
    let kind = attach.and_then(|a| a["Type"].as_str()).unwrap_or("Other");
    let helper = n["helper"].as_str().unwrap_or(port);
    if !port.is_empty() && !excluded_component_type(kind) {
        let mut candidates: Vec<_> = nodes
            .iter()
            .filter(|(_, v)| {
                if v.name != class {
                    return false;
                }
                let ancestors = &v.path[..v.path.len() - 1];
                let mut offset = 0;
                for part in id.split('/') {
                    let found = ancestors[offset..].iter().position(|p| {
                        p.eq_ignore_ascii_case(part)
                            || (part == port && p.eq_ignore_ascii_case(helper))
                    });
                    let Some(found) = found else { return false };
                    offset += found + 1;
                }
                true
            })
            .collect();
        // Invisible installed items have no assembled mesh. Use only an unambiguous
        // authoritative port, with zero additional offset and ordinary rotation inheritance.
        let mut port_only = false;
        if candidates.is_empty()
            && n["invisible_vehicle_port"] == true
            && n["no_rotation"] == false
            && ["offset_position", "offset_rotation"].iter().all(|k| {
                n[k].as_array()
                    .is_some_and(|a| a.iter().all(|v| v.as_f64() == Some(0.)))
            })
        {
            candidates = nodes
                .iter()
                .filter(|(_, v)| {
                    v.name.eq_ignore_ascii_case(port) || v.name.eq_ignore_ascii_case(helper)
                })
                .collect();
            port_only = true;
        }
        if candidates.len() == 1 {
            let (&index, anchor) = candidates[0];
            let inverse = anchor.world.inverse();
            let mut lo = Vec3::splat(f32::INFINITY);
            let mut hi = Vec3::splat(f32::NEG_INFINITY);
            // Bound the item's own geometry, excluding nested installed entity wrappers.
            for gn in doc.nodes().filter(|_| !port_only) {
                // GLBs may retain nodes outside the exported scene (e.g. Idris attachments).
                // Only reachable nodes have an authoritative ship-space transform.
                let Some(geometry_node) = nodes.get(&gn.index()) else {
                    continue;
                };
                let mut at = Some(gn.index());
                let mut belongs = false;
                while let Some(i) = at {
                    let Some(ancestor) = nodes.get(&i) else { break };
                    if i == index {
                        belongs = true;
                        break;
                    }
                    if n["children"].as_array().is_some_and(|cs| {
                        cs.iter()
                            .any(|c| c["class"].as_str() == Some(ancestor.name.as_str()))
                    }) {
                        break;
                    }
                    at = ancestor.parent;
                }
                if !belongs {
                    continue;
                }
                if let Some(mesh) = gn.mesh() {
                    for prim in mesh.primitives() {
                        let reader = prim.reader(|_| doc.blob.as_deref());
                        if let Some(ps) = reader.read_positions() {
                            for p in ps {
                                let p = (inverse * geometry_node.world)
                                    .transform_point3(Vec3::from_array(p));
                                lo = lo.min(p);
                                hi = hi.max(p)
                            }
                        }
                    }
                }
            }
            let mut volume = "component_mesh_local_AABB";
            if !lo.is_finite() || !hi.is_finite() {
                if let Some(a) = attach {
                    let read = |v: &Value| -> Option<Vec3> {
                        Some(Vec3::new(
                            v["x"].as_f64()? as f32,
                            v["y"].as_f64()? as f32,
                            v["z"].as_f64()? as f32,
                        ))
                    };
                    if let (Some(l), Some(h)) = (
                        read(&a["inventoryOccupancyLocalBoundsMin"]),
                        read(&a["inventoryOccupancyLocalBoundsMax"]),
                    ) {
                        lo = l;
                        hi = h;
                        volume = "source_inventory_bounds_not_damage_volume";
                    }
                }
            }
            if lo.is_finite() && hi.is_finite() && (hi - lo).min_element() > 0.00001 {
                let (scale, quat, position) = anchor.world.to_scale_rotation_translation();
                let center = anchor.world.transform_point3((lo + hi) * 0.5);
                let health = cs.and_then(|a| {
                    a.iter()
                        .find_map(|v| v.get("Health").and_then(Value::as_f64))
                });
                result.push(json!({"id":id,"class":class,"uuid":n["uuid"],"port_name":port,"type":kind,"center":vec(center),"anchor":vec(position),"position":vec(position),"quaternion":quat.to_array(),"rotation":[0,0,0],"scale":vec(scale),"halfSize":vec((hi-lo)*0.5*scale.abs()),"local_bounds":{"min":vec(lo),"max":vec(hi)},"parent_node":anchor.parent.map(|i|nodes[&i].name.clone()),"hierarchy_path":anchor.path,"geometry_source":n["geometry_source"],"invisible_in_source":port_only,"transform_source":if port_only{"Vehicle XML invisible item port + assembled NMC world matrix; zero component offset"}else{"StarBreaker assembled item-port/NMC/SOC hierarchy; parent world times local matrix"},"confidence":"source_derived","volume_source":volume,"volume_confidence":"source_derived","source":"Local Data.p4k / DataCore + assembled GLB","game_version":build,"game_build":build,"health":health,"health_source":"DataCore damage component Health","disable_threshold":null,"world_matrix":anchor.world.to_cols_array()}));
            } else {
                unresolved.push(
                    json!({"id":id,"class":class,"reason":"No usable mesh or source bounds"}),
                );
            }
        } else {
            unresolved.push(json!({"id":id,"class":class,"reason":"Ambiguous or missing port-qualified assembled node","matches":candidates.len()}));
        }
    }
    if let Some(children) = n["children"].as_array() {
        for c in children {
            components(c, &id, doc, nodes, build, result, unresolved)
        }
    }
}
fn write_glb(path: &Path, vertices: &[[f32; 3]], indices: &[u32]) -> Result<()> {
    let mut binary = Vec::new();
    for v in vertices {
        for x in v {
            binary.extend(x.to_le_bytes())
        }
    }
    let offset = binary.len();
    for i in indices {
        binary.extend(i.to_le_bytes())
    }
    let lo = vertices.iter().fold(Vec3::splat(f32::INFINITY), |a, p| {
        a.min(Vec3::from_array(*p))
    });
    let hi = vertices
        .iter()
        .fold(Vec3::splat(f32::NEG_INFINITY), |a, p| {
            a.max(Vec3::from_array(*p))
        });
    let mut j = serde_json::to_vec(
        &json!({"asset":{"version":"2.0","generator":"VECTOR local tactical import"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"mesh":0}],"meshes":[{"primitives":[{"attributes":{"POSITION":0},"indices":1}]}],"buffers":[{"byteLength":binary.len()}],"bufferViews":[{"buffer":0,"byteOffset":0,"byteLength":offset,"target":34962},{"buffer":0,"byteOffset":offset,"byteLength":binary.len()-offset,"target":34963}],"accessors":[{"bufferView":0,"componentType":5126,"count":vertices.len(),"type":"VEC3","min":vec(lo),"max":vec(hi)},{"bufferView":1,"componentType":5125,"count":indices.len(),"type":"SCALAR"}]}),
    )?;
    while j.len() % 4 != 0 {
        j.push(b' ')
    }
    let mut out = Vec::new();
    for x in [
        0x46546c67u32,
        2,
        (28 + j.len() + binary.len()) as u32,
        j.len() as u32,
        0x4e4f534a,
    ] {
        out.extend(x.to_le_bytes())
    }
    out.extend(j);
    out.extend((binary.len() as u32).to_le_bytes());
    out.extend(0x004e4942u32.to_le_bytes());
    out.extend(binary);
    fs::write(path, out)?;
    Ok(())
}
fn compact(vertices: &[[f32; 3]], indices: &[u32]) -> (Vec<[f32; 3]>, Vec<u32>) {
    let mut map = HashMap::new();
    let mut vs = vec![];
    let ids = indices
        .iter()
        .map(|i| {
            *map.entry(*i).or_insert_with(|| {
                let id = vs.len() as u32;
                vs.push(vertices[*i as usize]);
                id
            })
        })
        .collect();
    (vs, ids)
}
// Compact each source region before simplifying; retain original ship indices.
fn simplify_region(
    vertices: &[[f32; 3]],
    indices: &[u32],
    target: usize,
    error: f32,
) -> Result<(Vec<u32>, f32)> {
    if target >= indices.len() {
        return Ok((indices.to_vec(), 0.));
    }
    let mut map = HashMap::new();
    let mut original = Vec::new();
    let local: Vec<u32> = indices
        .iter()
        .map(|i| {
            *map.entry(*i).or_insert_with(|| {
                let next = original.len() as u32;
                original.push(*i);
                next
            })
        })
        .collect();
    let data: Vec<u8> = original
        .iter()
        .flat_map(|i| vertices[*i as usize].iter().flat_map(|f| f.to_le_bytes()))
        .collect();
    let adapter = meshopt::VertexDataAdapter::new(&data, 12, 0)?;
    let mut achieved = 0.;
    let simplified = meshopt::simplify(
        &local,
        &adapter,
        target,
        error,
        meshopt::SimplifyOptions::LockBorder,
        Some(&mut achieved),
    );
    Ok((
        simplified
            .into_iter()
            .map(|i| original[i as usize])
            .collect(),
        achieved,
    ))
}
type Region = (Vec<String>, String, Vec<u32>);
fn region_chunks(vertices: &[[f32; 3]], regions: &[Region], total_indices: usize, target: usize, error: f32, workers: usize) -> Result<(Vec<u32>, Vec<Value>, f32)> {
    let workers = workers.clamp(1, 4);
    let chunk_size = regions.len().div_ceil(workers * 4).clamp(1, 16);
    let pool = rayon::ThreadPoolBuilder::new().num_threads(workers).build()?;
    let completed = AtomicUsize::new(0);
    eprintln!("Targeting hull: {} source regions in batches of {chunk_size}; {workers} workers", regions.len());
    let batches: std::result::Result<Vec<_>, String> = pool.install(|| regions.par_chunks(chunk_size).map(|batch| {
        let output = batch.iter().map(|(_, _, region)| {
            let count = (target * 3 * region.len() / total_indices.max(1)).max(3).min(region.len());
            simplify_region(vertices, region, count, error).map_err(|error| error.to_string())
        }).collect::<std::result::Result<Vec<_>, String>>()?;
        let done = completed.fetch_add(batch.len(), Ordering::Relaxed) + batch.len();
        if done == regions.len() || (done - batch.len()) / 50 != done / 50 {eprintln!("Targeting hull chunks: {done}/{} regions", regions.len());}
        Ok(output)
    }).collect());
    // Indexed collection preserves input ordering regardless of worker completion order.
    let mut combined = Vec::new(); let mut mapping = Vec::new(); let mut achieved = 0_f32;
    for ((path, mesh_id, _), (indices, error)) in regions.iter().zip(batches?.into_iter().flatten()) {
        achieved = achieved.max(error);
        mapping.push(json!({"start":combined.len()/3,"count":indices.len()/3,"node_path":path,"mesh_id":mesh_id}));
        combined.extend(indices);
    }
    Ok((combined, mapping, achieved))
}
pub fn process(bytes: &[u8], loadout: &Value, out: &Path, build: &str) -> Result<Value> {
    let doc = gltf::Gltf::from_slice(bytes)?;
    let mut nodes = HashMap::new();
    for n in doc
        .default_scene()
        .or_else(|| doc.scenes().next())
        .ok_or("No scene")?
        .nodes()
    {
        visit(n, None, Mat4::IDENTITY, vec![], &mut nodes)
    }
    let mut result = vec![];
    let mut unresolved = vec![];
    components(
        loadout,
        "",
        &doc,
        &nodes,
        build,
        &mut result,
        &mut unresolved,
    );
    for c in &mut result {
        if c["type"] == "DockingAnimator" && c["class"].as_str().is_some_and(|name| name.to_ascii_lowercase().starts_with("door_")) {
            c["type"] = json!("Door");
        }
        let exterior = [
            "WeaponGun",
            "Turret",
            "Missile",
            "MissileLauncher",
            "MainThruster",
            "ManneuverThruster",
            "ManeuverThruster",
            "Door",
        ]
        .contains(&c["type"].as_str().unwrap_or(""));
        c["instance_id"] = c["id"].clone();
        c["item_uuid"] = c["uuid"].clone();
        c["parent_port"] = c["port_name"].clone();
        c["display_name"] = if c["type"] == "Door" {
            let port = c["port_name"].as_str().unwrap_or("Door").trim_start_matches("hardpoint_").trim_start_matches("Hardpoint_").replace('_', " ");
            json!(format!("Exterior door - {port}"))
        } else { c["class"].clone() };
        c["target_class"] = json!(if exterior {
            "EXTERIOR_COMPONENT"
        } else {
            "INTERNAL_COMPONENT"
        });
    }
    let mut vertices: Vec<[f32; 3]> = vec![];
    let mut indices = vec![];
    let mut collision_indices = vec![];
    let mut regions: Vec<Region> = vec![];
    let internal_classes: Vec<_> = result
        .iter()
        .filter(|c| {
            [
                "PowerPlant",
                "Shield",
                "Cooler",
                "QuantumDrive",
                "JumpDrive",
                "Radar",
                "Relay",
                "Battery",
                "LifeSupportGenerator",
            ]
            .contains(&c["type"].as_str().unwrap_or(""))
        })
        .filter_map(|c| c["class"].as_str())
        .collect();
    let mut weld = HashMap::new();
    let mut skipped = 0;
    for n in doc.nodes() {
        let Some(mesh) = n.mesh() else { continue };
        let Some(node) = nodes.get(&n.index()) else {
            continue;
        };
        // Source shield surfaces are visualization helpers, never tactical hull surfaces.
        if mesh.primitives().any(|p| {
            p.material()
                .name()
                .is_some_and(|x| x.to_lowercase().contains("shield"))
        }) {
            skipped += 1;
            continue;
        }
        for p in mesh.primitives() {
            if p.mode() != gltf::mesh::Mode::Triangles {
                continue;
            }
            let r = p.reader(|_| doc.blob.as_deref());
            let Some(ps) = r.read_positions() else {
                continue;
            };
            let ps: Vec<_> = ps
                .map(|p| node.world.transform_point3(Vec3::from_array(p)))
                .collect();
            let lo = ps.iter().fold(Vec3::splat(f32::INFINITY), |a, p| a.min(*p));
            let hi = ps
                .iter()
                .fold(Vec3::splat(f32::NEG_INFINITY), |a, p| a.max(*p));
            if (hi - lo).length() < 0.025 {
                skipped += 1;
                continue;
            }
            let local: Vec<u32> = ps
                .iter()
                .map(|p| {
                    let v = p.to_array();
                    let key = v.map(f32::to_bits);
                    *weld.entry(key).or_insert_with(|| {
                        let i = vertices.len() as u32;
                        vertices.push(v);
                        i
                    })
                })
                .collect();
            let ids: Vec<u32> = r
                .read_indices()
                .map(|v| v.into_u32().collect())
                .unwrap_or_else(|| (0..ps.len() as u32).collect());
            indices.extend(ids.iter().map(|i| local[*i as usize]));
            if !node
                .path
                .iter()
                .any(|name| internal_classes.contains(&name.as_str()))
            {
                let mapped: Vec<u32> = ids.iter().map(|i| local[*i as usize]).collect();
                collision_indices.extend(&mapped);
                regions.push((
                    node.path.clone(),
                    format!("node:{}:primitive:{}", n.index(), p.index()),
                    mapped,
                ));
            }
        }
    }
    if indices.is_empty() {
        return Err("No hull triangles".into());
    }
    let lo = vertices.iter().fold(Vec3::splat(f32::INFINITY), |a, p| {
        a.min(Vec3::from_array(*p))
    });
    let hi = vertices
        .iter()
        .fold(Vec3::splat(f32::NEG_INFINITY), |a, p| {
            a.max(Vec3::from_array(*p))
        });
    let length = (hi - lo).max_element();
    let budget = if length < 40. {
        140000
    } else if length < 100. {
        250000
    } else {
        400000
    };
    let data: Vec<u8> = vertices
        .iter()
        .flat_map(|v| v.iter().flat_map(|f| f.to_le_bytes()))
        .collect();
    let adapter = meshopt::VertexDataAdapter::new(&data, 12, 0)?;
    let mut stats = vec![];
    let mut structural_regions = vec![];
    for (file, target, error) in [
        ("visual_lod0.glb", budget, 0.005),
        ("visual_lod1.glb", budget / 2, 0.012),
        ("visual_lod2.glb", budget / 4, 0.025),
        ("targeting_hull.glb", budget / 3, 0.003),
    ] {
        eprintln!("Simplifying {file}: {} source triangles", indices.len() / 3);
        let mut achieved: f32 = 0.;
        let simplified = if file == "targeting_hull.glb" {
            let (combined, mapping, region_error) = region_chunks(&vertices, &regions, collision_indices.len(), target, error, crate::workers::count())?;
            structural_regions = mapping; achieved = region_error;
            combined
        } else {
            meshopt::simplify(
                if file == "targeting_hull.glb" {
                    &collision_indices
                } else {
                    &indices
                },
                &adapter,
                (target * 3).min(indices.len()),
                error,
                meshopt::SimplifyOptions::LockBorder,
                Some(&mut achieved),
            )
        };
        let (v, i) = compact(&vertices, &simplified);
        write_glb(&out.join(file), &v, &i)?;
        eprintln!("Written {file}: {} triangles", i.len() / 3);
        stats.push(json!({"file":file,"triangles":i.len()/3,"vertices":v.len(),"target_triangles":target,"relative_error":achieved,"bytes":fs::metadata(out.join(file))?.len()}));
    }
    fs::copy(out.join("targeting_hull.glb"), out.join("collision.glb"))?;
    let metadata = json!({"orientation":{"forward_axis":[0,0,-1],"up_axis":[0,1,0],"right_axis":[1,0,0]},"processing_workers":crate::workers::count(),"processing_chunk_regions":regions.len().div_ceil(crate::workers::count()*4).clamp(1,16),"structural_regions":structural_regions,"schema":1,"ship_id":loadout["uuid"],"ship_class":loadout["class"],"game_version":build,"model":"visual_lod0.glb","lods":["visual_lod0.glb","visual_lod1.glb","visual_lod2.glb"],"collision":"targeting_hull.glb","targeting_hull":"targeting_hull.glb","confidence":"source_derived","source":"Local Data.p4k / pinned StarBreaker 08302fb","components":result,"bulkheads":[],"unresolved":unresolved,"bounds":{"min":vec(lo),"max":vec(hi)},"source_triangles":indices.len()/3,"removed_tiny_or_shield_primitives":skipped,"meshes":stats,"notes":["Source transforms preserved through assembled hierarchy. Rest pose, no runtime articulation.","Volumes are local mesh AABBs transformed to ship space, not verified damage volumes.","Meshoptimizer bounded-error simplification may exceed triangle targets to preserve borders.","The targeting hull preserves the simplified external silhouette and excludes internal equipment meshes; it is not the game's collision asset."]});
    fs::write(
        out.join("components.json"),
        serde_json::to_vec_pretty(&metadata["components"])?,
    )?;
    fs::write(
        out.join("metadata.json"),
        serde_json::to_vec_pretty(&metadata)?,
    )?;
    Ok(metadata)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn defensive_launchers_are_excluded() {
        assert!(excluded_component_type("WeaponDefensive"));
        assert!(!excluded_component_type("WeaponGun"));
    }
    #[test]
    fn component_bounds_ignore_nodes_outside_active_scene() {
        let value = json!({"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"name":"port","children":[1]},{"name":"component","translation":[4.,0.,0.]},{"name":"orphan","translation":[900.,0.,0.]}]});
        let doc = gltf::Gltf::from_slice(&serde_json::to_vec(&value).unwrap()).unwrap();
        let mut nodes = HashMap::new();
        visit(
            doc.nodes().next().unwrap(),
            None,
            Mat4::IDENTITY,
            vec![],
            &mut nodes,
        );
        let loadout = json!({"port":"port","class":"component","children":[{"class":"nested"}],"record":{"_RecordValue_":{"Components":[{"AttachDef":{"Type":"PowerPlant","inventoryOccupancyLocalBoundsMin":{"x":-1.,"y":-1.,"z":-1.},"inventoryOccupancyLocalBoundsMax":{"x":1.,"y":1.,"z":1.}}}]}}});
        let (mut result, mut unresolved) = (vec![], vec![]);
        components(
            &loadout,
            "",
            &doc,
            &nodes,
            "test",
            &mut result,
            &mut unresolved,
        );
        assert_eq!(result.len(), 1);
        assert_eq!(result[0]["center"], json!([4., 0., 0.]));
        assert_eq!(result[0]["halfSize"], json!([1., 1., 1.]));
        assert!(!nodes.contains_key(&2));
    }
    #[test]
    fn composed_parent_child_port_component() {
        let value = json!({"asset":{"version":"2.0"},"scene":0,"scenes":[{"nodes":[0]}],"nodes":[{"name":"parent","rotation":[0.,0.,0.70710677,0.70710677],"children":[1]},{"name":"part","translation":[2.,0.,0.],"children":[2]},{"name":"port","translation":[3.,0.,0.],"children":[3]},{"name":"component","translation":[1.,0.,0.]}]});
        let doc = gltf::Gltf::from_slice(&serde_json::to_vec(&value).unwrap()).unwrap();
        let mut nodes = HashMap::new();
        visit(
            doc.nodes().next().unwrap(),
            None,
            Mat4::IDENTITY,
            vec![],
            &mut nodes,
        );
        let p = nodes[&3].world.transform_point3(Vec3::ZERO);
        assert!((p - Vec3::new(0., 6., 0.)).length() < 0.0001);
        assert_eq!(nodes[&3].path, vec!["parent", "part", "port", "component"]);
    }
}
#[test]
fn tactical_triangles_retain_source_node_identity() {
    let root = std::env::temp_dir().join(format!("vector-structure-import-{}", std::process::id()));
    fs::create_dir_all(&root).unwrap();
    let source = root.join("source.glb");
    write_glb(
        &source,
        &[[-1., 0., 0.], [1., 0., 0.], [0., 2., 0.]],
        &[0, 1, 2],
    )
    .unwrap();
    let metadata = process(
        &fs::read(&source).unwrap(),
        &json!({"uuid":"test","class":"test"}),
        &root,
        "test-build",
    )
    .unwrap();
    assert_eq!(metadata["structural_regions"][0]["start"], 0);
    assert_eq!(metadata["structural_regions"][0]["count"], 1);
    assert_eq!(
        metadata["structural_regions"][0]["node_path"],
        json!(["unnamed"])
    );
    assert_eq!(metadata["orientation"]["forward_axis"], json!([0, 0, -1]));
    let doc = gltf::Gltf::from_slice(&fs::read(root.join("targeting_hull.glb")).unwrap()).unwrap();
    assert_eq!(
        doc.meshes()
            .next()
            .unwrap()
            .primitives()
            .next()
            .unwrap()
            .reader(|_| doc.blob.as_deref())
            .read_indices()
            .unwrap()
            .into_u32()
            .count(),
        3
    );
}

#[test]
fn sparse_regions_preserve_global_indices_and_error() {
    let mut vertices = vec![[999., 999., 999.]; 10000];
    vertices.extend([
        [-1., 0., 0.],
        [1., 0., 0.],
        [1., 2., 0.],
        [-1., 2., 0.],
        [0., 1., 0.],
    ]);
    let indices = vec![
        10000, 10001, 10004, 10001, 10002, 10004, 10002, 10003, 10004, 10003, 10000, 10004,
    ];
    let (result, error) = simplify_region(&vertices, &indices, 6, 0.003).unwrap();
    assert!(!result.is_empty());
    assert!(result.iter().all(|i| (10000..10005).contains(i)));
    assert!(error <= 0.003);
    let (local_vertices, local_indices) = compact(&vertices, &indices);
    let (expected, _) = simplify_region(&local_vertices, &local_indices, 6, 0.003).unwrap();
    let actual: Vec<_> = result.iter().map(|i| vertices[*i as usize]).collect();
    let expected: Vec<_> = expected
        .iter()
        .map(|i| local_vertices[*i as usize])
        .collect();
    assert_eq!(actual, expected);
}

#[test]
fn parallel_region_chunks_match_serial_geometry_and_source_identity() {
    let vertices = vec![[0.,0.,0.],[2.,0.,0.],[2.,2.,0.],[0.,2.,0.],[1.,1.,0.]];
    let regions: Vec<Region> = (0..41).map(|i|(vec![format!("Part{i}")],format!("mesh-{i}"),vec![0,1,4,1,2,4,2,3,4,3,0,4])).collect();
    let sequential=region_chunks(&vertices,&regions,41*12,41*2,0.003,1).unwrap();
    let parallel=region_chunks(&vertices,&regions,41*12,41*2,0.003,4).unwrap();
    assert_eq!(sequential,parallel);
    let mut offset=0;
    for (i,region) in parallel.1.iter().enumerate(){assert_eq!(region["mesh_id"],format!("mesh-{i}"));assert_eq!(region["start"],offset);offset+=region["count"].as_u64().unwrap();}
    assert_eq!(offset as usize*3,parallel.0.len());
}
