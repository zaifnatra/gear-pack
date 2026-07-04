'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { getGearItems } from '@/app/actions/gear'
import {
    Backpack,
    Bed,
    Check,
    CheckCircle2,
    CircleAlert,
    CloudRain,
    CookingPot,
    Droplets,
    Flame,
    Layers,
    Plus,
    Shirt,
    Sun,
    Tent,
    Thermometer,
    type LucideIcon,
} from 'lucide-react'

interface RecommendedGearProps {
    tripId: string
    userId: string
    tripType?: string
    startDate: Date
    days: number
}

type ClosetItem = {
    id: string
    name: string
    brand?: string | null
    weightGrams?: number | null
    category?: {
        name?: string | null
    } | null
}

export function RecommendedGear({ userId, startDate, days }: RecommendedGearProps) {
    const [closet, setCloset] = useState<ClosetItem[]>([])
    const [loading, setLoading] = useState(true)

    useEffect(() => {
        let isMounted = true

        getGearItems(userId).then((res) => {
            if (!isMounted) return

            if (res.success && res.data) {
                setCloset(res.data)
            }
            setLoading(false)
        })

        return () => {
            isMounted = false
        }
    }, [userId])

    // --- LOGIC ENGINE ---

    // 1. Determine Season & Weather Inference
    const month = new Date(startDate).getMonth() // 0-11
    const isWinter = month >= 11 || month <= 2 // Dec, Jan, Feb, Mar
    const isSummer = month >= 5 && month <= 7 // Jun, Jul, Aug
    // const isShoulder = !isWinter && !isSummer

    // 2. Filter Essentials based on Duration
    const isOvernight = days > 1

    const essentialCategories = [
        { category: 'Pack', icon: Backpack, match: ['pack', 'backpack'], required: true, addLabel: 'Add a pack' },
        // Only require shelter/sleep/kitchen for overnight trips
        { category: 'Shelter', icon: Tent, match: ['tent', 'shelter', 'hammock', 'bivy'], required: isOvernight, addLabel: 'Add shelter' },
        { category: 'Sleep System', icon: Bed, match: ['sleeping bag', 'quilt', 'pad'], required: isOvernight, addLabel: 'Add sleep gear' },
        { category: 'Kitchen', icon: CookingPot, match: ['stove', 'cook'], required: isOvernight, addLabel: 'Add kitchen gear' },
        // Always good to have water filtration
        { category: 'Hydration', icon: Droplets, match: ['filter', 'bottle', 'bladder'], required: true, addLabel: 'Add hydration gear' },
    ]

    const essentials = essentialCategories.filter(c => c.required).map(cat => ({
        ...cat,
        matches: closet.filter(item => {
            const searchStr = (item.name + ' ' + (item.category?.name || '')).toLowerCase()
            return cat.match.some(m => searchStr.includes(m))
        })
    }))

    // 3. Layering System Recommendations
    const layeringSystem = [
        { category: 'Shell / Rain', icon: CloudRain, match: ['rain', 'shell', 'gore-tex'], required: true, reason: 'Always bring rain protection.', addLabel: 'Add rain shell' },
        { category: 'Mid Layer (Fleece)', icon: Shirt, match: ['fleece', 'midlayer', 'r1'], required: true, reason: 'Essential for active warmth.', addLabel: 'Add mid layer' },
        { category: 'Insulation (Puffy)', icon: Flame, match: ['down', 'puffy', 'synthetic', 'insul'], required: isWinter || !isSummer, reason: isWinter ? 'Critical for winter safety.' : 'Good for breaks and emergencies.', addLabel: 'Add insulation' },
        { category: 'Base Layer', icon: Thermometer, match: ['base', 'thermal', 'merino'], required: isWinter, reason: 'Moisture management is key in cold.', addLabel: 'Add base layer' },
        { category: 'Sun Hoody', icon: Sun, match: ['sun', 'hoody', 'uv'], required: isSummer, reason: 'Protection from high UV exposure.', addLabel: 'Add sun layer' },
    ]

    const layers = layeringSystem.filter(l => l.required).map(layer => ({
        ...layer,
        matches: closet.filter(item => {
            const searchStr = (item.name + ' ' + (item.category?.name || '')).toLowerCase()
            return layer.match.some(m => searchStr.includes(m))
        })
    }))

    if (loading) return <div className="h-40 animate-pulse rounded-xl bg-neutral-100 dark:bg-neutral-800" />

    return (
        <div className="space-y-6">
            {/* Essentials Section */}
            <div className="rounded-xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
                <h2 className="mb-4 text-lg font-semibold flex items-center gap-2">
                    <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                    Smart Essentials
                </h2>
                <div className="space-y-4">
                    {essentials.map((rec) => (
                        <RecommendationRow key={rec.category} item={rec} />
                    ))}
                </div>
            </div>

            {/* Layering Section */}
            <div className="rounded-xl border border-neutral-200 bg-white p-6 dark:border-neutral-800 dark:bg-neutral-900">
                <div className="mb-4">
                    <h2 className="text-lg font-semibold flex items-center gap-2">
                        <Layers className="h-5 w-5 text-sky-600" aria-hidden="true" />
                        Layering Guide
                    </h2>
                    <p className="text-sm text-neutral-500">
                        {isWinter ? 'Winter conditions detected. Prioritize warmth.' : isSummer ? 'Summer conditions. Focus on sun protection and breathability.' : 'Shoulder season. Bring layers for changing weather.'}
                    </p>
                </div>
                <div className="space-y-4">
                    {layers.map((rec) => (
                        <RecommendationRow key={rec.category} item={rec} />
                    ))}
                </div>
            </div>
        </div>
    )
}

type RecommendationItem = {
    category: string
    icon: LucideIcon
    match: string[]
    required: boolean
    reason?: string
    addLabel: string
    matches: ClosetItem[]
}

function RecommendationRow({ item }: { item: RecommendationItem }) {
    const Icon = item.icon

    return (
        <div className="flex items-start gap-4 rounded-lg border border-transparent p-2 -mx-2 transition-colors hover:border-neutral-100 hover:bg-neutral-50/70 dark:hover:border-neutral-800 dark:hover:bg-neutral-950/60">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-200">
                <Icon className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                    <h4 className="font-medium text-neutral-900 dark:text-neutral-100">{item.category}</h4>
                    {item.reason && <span className="text-[10px] text-neutral-400 uppercase tracking-wider">{item.reason}</span>}
                </div>

                {item.matches.length > 0 ? (
                    <div className="mt-2 space-y-2">
                        {item.matches.map((m) => (
                            <div key={m.id} className="flex items-center gap-2 text-sm text-emerald-600 dark:text-emerald-400">
                                <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                                <span className="truncate">{m.name}</span>
                                {m.weightGrams && <span className="text-xs text-neutral-400">({m.weightGrams}g)</span>}
                            </div>
                        ))}
                    </div>
                ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-1.5 text-sm text-amber-600 dark:text-amber-500">
                            <CircleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                            <span>Missing from closet</span>
                        </div>
                        <Link
                            href={`/dashboard/gear?intent=add&category=${encodeURIComponent(item.category)}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/40"
                        >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            {item.addLabel}
                        </Link>
                    </div>
                )}
            </div>
        </div>
    )
}
