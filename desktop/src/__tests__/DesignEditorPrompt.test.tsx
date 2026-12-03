import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DesignWorkshop from '../renderer/components/training/DesignWorkshop';

it('defaults to CapCut and copies the selected editor prompt', async () => {
  const writeText = jest.fn().mockResolvedValue(undefined);
  const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  try {
    render(<DesignWorkshop state={{ enrolled: true, completed: [1, 2, 3] }} update={jest.fn()} lessonVisible adminMode onOpenTool={jest.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Day 4 —/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    expect(screen.getByRole('button', { name: 'CapCut' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('blockquote')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Prompt copied' })).toBeInTheDocument());
    expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('https://github.com/renezander030/capcut-cli'));
    fireEvent.click(screen.getByRole('button', { name: 'Adobe Premiere Pro' }));
    expect(screen.getByRole('button', { name: 'Adobe Premiere Pro' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getAllByRole('blockquote')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Copy prompt' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith(expect.stringContaining('https://github.com/leancoderkavy/premiere-pro-mcp')));
  } finally {
    if (original) Object.defineProperty(navigator, 'clipboard', original);
    else Reflect.deleteProperty(navigator, 'clipboard');
  }
});
