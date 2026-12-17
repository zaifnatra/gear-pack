import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { DemoDestination } from '../DemoDestination'

const destination = { id: 'island', kind: 'place' as const, name: 'Algonquin Island', location: 'Algonquin Island, Ontario, Canada · 45.1834, -80.0997', latitude: 45.1834, longitude: -80.09967, source: 'GeoNames via Open-Meteo' }
afterEach(() => vi.unstubAllGlobals())

it('returns keyboard focus after choosing a searched destination', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ success: true, data: [destination] }) }))
  render(<DemoDestination onSelect={vi.fn()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Add a destination' }))
  await userEvent.type(screen.getByLabelText('Find a hike or place'), 'Algonquin')
  await userEvent.click(screen.getByRole('button', { name: 'Search' }))
  const choice = await screen.findByRole('button', { name: /45.1834, -80.0997/ })
  choice.focus()
  await userEvent.keyboard('{Enter}')
  expect(screen.getByRole('button', { name: 'Add a destination' })).toHaveFocus()
})

it('keeps the chosen location visible after search closes and restores focus after removal', async () => {
  render(<DemoDestination destination={destination} onSelect={vi.fn()} />)
  expect(screen.getByText(destination.location)).toBeInTheDocument()
  await userEvent.click(screen.getByRole('button', { name: 'Change destination' }))
  const remove = screen.getByRole('button', { name: 'Remove destination' })
  remove.focus(); fireEvent.click(remove)
  expect(screen.getByRole('button', { name: 'Change destination' })).toHaveFocus()
})
