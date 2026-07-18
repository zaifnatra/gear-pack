'use client'

import { useEffect, useMemo, useRef } from 'react'
import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from 'framer-motion'
import { Leaf as LeafIcon } from 'lucide-react'

interface LeafData {
  id: number
  top: number
  left: number
  size: number
  depth: number
  rotate: number
  duration: number
  delay: number
  flip: boolean
  colorClass: string
}

const COLORS = [
  'text-emerald-300',
  'text-emerald-400',
  'text-emerald-500',
  'text-lime-300',
  'text-teal-400',
  'text-green-300',
]

function generateLeaves(count: number): LeafData[] {
  return Array.from({ length: count }, (_, id) => {
    const depth = Math.random()
    return {
      id,
      top: Math.random() * 100,
      left: Math.random() * 100,
      size: 14 + depth * 42,
      depth,
      rotate: Math.random() * 360,
      duration: 10 + Math.random() * 10,
      delay: Math.random() * 6,
      flip: Math.random() > 0.5,
      colorClass: COLORS[Math.floor(Math.random() * COLORS.length)],
    }
  })
}

function ParallaxLeaf({
  leaf,
  mouseX,
  mouseY,
}: {
  leaf: LeafData
  mouseX: MotionValue<number>
  mouseY: MotionValue<number>
}) {
  const range = 8 + leaf.depth * 26
  const rawX = useTransform(mouseX, [-0.5, 0.5], [-range, range])
  const rawY = useTransform(mouseY, [-0.5, 0.5], [-range, range])
  const x = useSpring(rawX, { stiffness: 45, damping: 18, mass: 0.6 })
  const y = useSpring(rawY, { stiffness: 45, damping: 18, mass: 0.6 })

  return (
    <motion.div
      className="absolute"
      style={{
        top: `${leaf.top}%`,
        left: `${leaf.left}%`,
        x,
        y,
        filter: `blur(${(1 - leaf.depth) * 2.5}px)`,
        opacity: 0.22 + leaf.depth * 0.5,
        zIndex: Math.round(leaf.depth * 10),
      }}
      animate={{
        y: [0, -22, 0, 16, 0],
        x: [0, 8, -6, 4, 0],
        rotate: [leaf.rotate, leaf.rotate + 16, leaf.rotate - 10, leaf.rotate + 6, leaf.rotate],
      }}
      transition={{
        duration: leaf.duration,
        delay: leaf.delay,
        repeat: Infinity,
        ease: 'easeInOut',
      }}
    >
      <LeafIcon
        className={leaf.colorClass}
        style={{
          width: leaf.size,
          height: leaf.size,
          transform: leaf.flip ? 'scaleX(-1)' : undefined,
        }}
        strokeWidth={1.25}
        fill="currentColor"
        fillOpacity={0.18}
      />
    </motion.div>
  )
}

export default function FloatingLeaves({
  count = 16,
  className,
}: {
  count?: number
  className?: string
}) {
  const leaves = useMemo(() => generateLeaves(count), [count])
  const mouseX = useMotionValue(0)
  const mouseY = useMotionValue(0)
  const frame = useRef<number | null>(null)

  useEffect(() => {
    function handleMove(e: MouseEvent) {
      if (frame.current) cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        mouseX.set(e.clientX / window.innerWidth - 0.5)
        mouseY.set(e.clientY / window.innerHeight - 0.5)
      })
    }
    window.addEventListener('mousemove', handleMove)
    return () => {
      window.removeEventListener('mousemove', handleMove)
      if (frame.current) cancelAnimationFrame(frame.current)
    }
  }, [mouseX, mouseY])

  return (
    <div
      className={`absolute inset-0 overflow-hidden pointer-events-none ${className ?? ''}`}
      aria-hidden="true"
    >
      {leaves.map((leaf) => (
        <ParallaxLeaf key={leaf.id} leaf={leaf} mouseX={mouseX} mouseY={mouseY} />
      ))}
    </div>
  )
}
