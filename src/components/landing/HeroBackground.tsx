'use client'

import { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import Image from 'next/image'

const HERO_IMAGES = [
  { src: '/header4.jpg', alt: 'Sunlit forest overlook from a mountain trail' },
  { src: '/header1.jpg', alt: 'Golden valley beneath the Andes mountains' },
  { src: '/header3.jpg', alt: 'Paddling a still lake surrounded by pine forest' },
]

export default function HeroBackground({ intervalMs = 7000 }: { intervalMs?: number }) {
  const [index, setIndex] = useState(0)

  useEffect(() => {
    const id = setInterval(() => {
      setIndex((i) => (i + 1) % HERO_IMAGES.length)
    }, intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])

  return (
    <div className="absolute inset-0 overflow-hidden">
      <AnimatePresence>
        <motion.div
          key={HERO_IMAGES[index].src}
          initial={{ opacity: 0, scale: 1.06 }}
          animate={{ opacity: 1, scale: 1.14 }}
          exit={{ opacity: 0 }}
          transition={{
            opacity: { duration: 1.8, ease: 'easeInOut' },
            scale: { duration: intervalMs / 1000 + 1.8, ease: 'linear' },
          }}
          className="absolute inset-0"
        >
          <Image
            src={HERO_IMAGES[index].src}
            alt={HERO_IMAGES[index].alt}
            fill
            priority={index === 0}
            className="object-cover"
            sizes="(min-width: 1024px) 50vw, 100vw"
          />
        </motion.div>
      </AnimatePresence>
    </div>
  )
}
