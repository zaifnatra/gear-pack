import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { DemoApp } from '../DemoApp'
import { getDemoTripSnapshot, readDemoTrip, saveDemoTrip } from '@/lib/demo-trip'

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn() }) }))
const destination = { id: 'toronto', kind: 'place', name: 'Toronto', location: 'Toronto, Ontario, Canada', latitude: 43.65, longitude: -79.38, source: 'GeoNames via Open-Meteo' }
const trip = { friends: ['Alex'], items: [{ id: 'tent', carrier: 'You', packed: false }] }
beforeEach(() => {
  saveDemoTrip(trip)
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [destination] }) }))
})
afterEach(() => { vi.unstubAllGlobals(); saveDemoTrip(null) })

it('lets a guest choose a destination and retains it across packing edits and reloads', async () => {
  const first = render(<DemoApp initialView="Trips" resumeTrip />)
  await userEvent.click(screen.getByRole('button', { name: 'Add a destination' }))
  await userEvent.type(screen.getByLabelText('Find a hike or place'), 'Toronto')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  await userEvent.click(await screen.findByRole('button', { name: /Toronto, Ontario, Canada/ }))
  expect(screen.getByRole('heading', { name: 'Toronto', level: 1 })).toBeInTheDocument()
  expect(screen.queryByLabelText('Find a hike or place')).not.toBeInTheDocument()
  await userEvent.click(screen.getByLabelText('Packed Two-person tent'))
  expect(readDemoTrip(getDemoTripSnapshot())).toMatchObject({ destination, items: [{ packed: true }] })
  first.unmount()
  render(<DemoApp initialView="Trips" resumeTrip />)
  expect(screen.getByRole('heading', { name: 'Toronto', level: 1 })).toBeInTheDocument()
  expect(screen.getByLabelText('Packed Two-person tent')).toBeChecked()
  expect(screen.getByRole('link', { name: 'Create account' })).toHaveAttribute('href', expect.stringContaining('demo=trip'))
})

it('can remove a destination without losing any packed gear', async () => {
  saveDemoTrip({ ...trip, destination })
  render(<DemoApp initialView="Trips" resumeTrip />)
  await userEvent.click(screen.getByRole('button', { name: 'Change destination' }))
  await userEvent.click(screen.getByRole('button', { name: 'Remove destination' }))
  await waitFor(() => expect(readDemoTrip(getDemoTripSnapshot())?.destination).toBeUndefined())
  expect(readDemoTrip(getDemoTripSnapshot())?.items).toEqual(trip.items)
  expect(screen.getByRole('heading', { name: 'Weekend with the crew', level: 1 })).toBeInTheDocument()
})
