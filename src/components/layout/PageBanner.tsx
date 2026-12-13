import Image from 'next/image'

export function PageBanner({ title, description, image, children }: { title: string; description: string; image: string; children?: React.ReactNode }) {
  return (
    <div className="relative flex min-h-[240px] flex-col justify-end overflow-hidden rounded-3xl bg-neutral-900 p-7 text-white shadow-lg shadow-black/10 sm:min-h-[260px] sm:p-10">
      <Image src={image} alt="" fill priority sizes="(max-width: 768px) 100vw, 80vw" className="object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/10" />
      <div className="relative flex flex-col justify-between gap-6 sm:flex-row sm:items-end">
        <div className="max-w-xl"><h1 className="font-heading text-4xl font-bold tracking-tight sm:text-5xl">{title}</h1><p className="mt-3 text-sm leading-6 text-neutral-200 sm:text-base">{description}</p></div>
        {children && <div className="shrink-0">{children}</div>}
      </div>
    </div>
  )
}
