import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReservationDeadline } from '../ReservationDeadline';

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

it('refreshes an open pickup list when its reservation expires', async () => {
  vi.useFakeTimers();
  const until = new Date(Date.now() + 1000);
  const view = render(<ReservationDeadline until={until} />);
  expect(view.container.querySelector('time')).toHaveAttribute('datetime', until.toISOString());
  await act(async () => vi.advanceTimersByTime(1001));
  expect(screen.getByText('Reservation expired. Checking availability…')).toBeInTheDocument();
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});

it('cancels an old deadline when a fresh hold replaces it', async () => {
  vi.useFakeTimers();
  const view = render(<ReservationDeadline until={new Date(Date.now() + 1000)} />);
  view.rerender(<ReservationDeadline until={new Date(Date.now() + 5000)} />);
  await act(async () => vi.advanceTimersByTime(1001));
  expect(mocks.refresh).not.toHaveBeenCalled();
  expect(screen.getByText(/Held until/)).toBeInTheDocument();
  await act(async () => vi.advanceTimersByTime(4000));
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
});
