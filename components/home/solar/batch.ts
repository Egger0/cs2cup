import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function mergeByMaterial(root: T.Object3D, keep: (mesh: T.Mesh) => boolean) {
  root.updateMatrixWorld(true)
  const inverse = root.matrixWorld.clone().invert()
  const groups = new Map<T.Material, T.BufferGeometry[]>()
  const kept: T.Mesh[] = []
  root.traverse(object => {
    if (!(object instanceof T.Mesh) || Array.isArray(object.material)) return
    if (keep(object)) return void kept.push(object)
    const geometry = object.geometry.index
      ? object.geometry.toNonIndexed()
      : object.geometry.clone()
    geometry.deleteAttribute('uv')
    geometry.applyMatrix4(inverse.clone().multiply(object.matrixWorld))
    groups.set(object.material, [...(groups.get(object.material) ?? []), geometry])
    object.geometry.dispose()
  })
  const merged = new T.Group()
  merged.name = root.name
  for (const [material, geometries] of groups) {
    merged.add(new T.Mesh(mergeGeometries(geometries), material))
    geometries.forEach(geometry => geometry.dispose())
  }
  for (const mesh of kept) {
    inverse.clone().multiply(mesh.matrixWorld).decompose(mesh.position, mesh.quaternion, mesh.scale)
    merged.add(mesh)
  }
  return merged
}

export function instanced(
  geometry: T.BufferGeometry,
  material: T.Material,
  count: number,
  place: (index: number, target: T.Object3D) => void,
) {
  const mesh = new T.InstancedMesh(geometry, material, count)
  const target = new T.Object3D()
  for (let index = 0; index < count; index++) {
    target.position.set(0, 0, 0)
    target.rotation.set(0, 0, 0)
    target.scale.setScalar(1)
    place(index, target)
    target.updateMatrix()
    mesh.setMatrixAt(index, target.matrix)
  }
  mesh.instanceMatrix.needsUpdate = true
  mesh.computeBoundingSphere()
  return mesh
}
