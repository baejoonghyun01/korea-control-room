import { useLayoutEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'

// 라벨은 Canvas 밖의 일반 DOM으로 그리고, Canvas 안의 LabelProjector가 화면 좌표만 갱신한다
const items = new Map()

export function Label({ at, children, as: Tag = 'div', className, ...rest }) {
  const ref = useRef()
  const [x, y, z] = at
  useLayoutEffect(() => {
    const el = ref.current
    el.style.visibility = 'hidden'; items.set(el, new THREE.Vector3(x, y, z))
    return () => { items.delete(el) }
  }, [x, y, z])
  return <Tag ref={ref} className={`label ${className}`} {...rest}>{children}</Tag>
}

const v = new THREE.Vector3()
export function LabelProjector() {
  useFrame(({ camera, size }) => {
    camera.updateMatrixWorld()
    for (const [el, p] of items) {
      v.copy(p).project(camera)
      const on = v.z < 1 && Math.abs(v.x) < 1.1 && Math.abs(v.y) < 1.1
      el.style.visibility = on ? 'visible' : 'hidden'
      if (!on) continue
      el.style.transform = `translate(${(((v.x + 1) / 2) * size.width).toFixed(1)}px, ${(((1 - v.y) / 2) * size.height).toFixed(1)}px) translate(-50%, -100%)`
      el.style.zIndex = Math.round((1 - v.z) * 1e5) // 가까운 라벨이 위로
    }
  })
  return null
}
