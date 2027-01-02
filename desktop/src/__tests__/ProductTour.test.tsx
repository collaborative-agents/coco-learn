import '@testing-library/jest-dom';
import { act, render, screen, fireEvent } from '@testing-library/react';
import ProductTour from '../renderer/components/getting-started/ProductTour';

it('resumes the optional product tour independently of building a game or starting Agent 101', async () => {
  const invoke = jest.fn(async (_channel: string, step?: number) => step ?? 1);
  (window as any).electron = { ipcRenderer: { invoke } };
  await act(async () => { render(<ProductTour />); });
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  click('Resume tour');
  expect(screen.getByText(/2 of 3/)).toBeVisible();
  click('Maybe later');
  expect(screen.queryByText(/2 of 3/)).toBeNull();
  click('Resume tour');
  click('Next');
  click('Finish tour');
  expect(screen.getByText('Completed')).toBeVisible();
  expect(invoke).toHaveBeenLastCalledWith('product-tour-progress', 3);
  expect(invoke.mock.calls.every(([channel]) => channel === 'product-tour-progress')).toBe(true);
});
