import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ListingPhoto, LISTING_DETAIL_IMAGE_SIZES } from '../ListingPhoto';

it('keeps detail photos bounded and recovers after replacing a failed URL', () => {
  const view = render(<ListingPhoto imageUrl="/tent.jpg" title="Trail tent" />);
  const photo = screen.getByRole('img', { name: 'Trail tent' });
  expect(photo).toHaveAttribute('sizes', LISTING_DETAIL_IMAGE_SIZES);
  expect(photo.parentElement).toHaveClass('aspect-square');
  fireEvent.error(photo);
  expect(screen.getByText('Photo unavailable')).toBeInTheDocument();
  view.rerender(<ListingPhoto imageUrl="/replacement.jpg" title="Trail tent" />);
  expect(screen.getByRole('img', { name: 'Trail tent' }).getAttribute('src')).toContain('replacement.jpg');
});
it('reserves a fixed thumbnail slot and renders external URLs directly', () => {
  const { container } = render(<ListingPhoto imageUrl="https://other.example/tent.jpg" title="Trail tent" thumbnail />);
  const photo = container.querySelector('img')!;
  expect(photo).not.toHaveAttribute('srcset');
  expect(photo).toHaveAttribute('src', 'https://other.example/tent.jpg');
  expect(photo.parentElement).toHaveClass('h-16', 'w-16', 'shrink-0');
  fireEvent.error(photo);
  expect(screen.getByText('Photo unavailable')).toBeInTheDocument();
});
it('distinguishes an absent photo from a failed one', () => {
  render(<ListingPhoto imageUrl={null} title="Trail tent" />);
  expect(screen.getByText('No photo yet')).toBeInTheDocument();
  expect(screen.queryByRole('img')).not.toBeInTheDocument();
});
