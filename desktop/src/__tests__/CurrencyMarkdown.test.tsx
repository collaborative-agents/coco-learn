import { render } from '@testing-library/react';
import { NotificationBubble } from '../renderer/components/NotificationView';
import { TutorMessage } from '../renderer/components/chat/MessageContent';

const payments = `**PAYMENTS:** Six $50 performance awards will be offered.

- **Top 3 Most Improved ($50 each per group):** Awarded for improvement.

*[Optional: Each participant is eligible to receive at most one $50 award; if a participant qualifies in both categories, the second award will go to the next highest-ranking participant.]* Awards will be delivered electronically as a $50 gift card via Amazon or Tremendous.`;

for (const kind of ['chat', 'notification']) {
  describe(`${kind} currency rendering`, () => {
    const show = (text: string) =>
      render(
        kind === 'chat' ? (
          <TutorMessage text={text} />
        ) : (
          <NotificationBubble message={text} expanded />
        ),
      );

    it('keeps payment amounts and prose readable with markdown formatting', () => {
      const { container } = show(payments);
      expect(container.querySelector('.katex')).toBeNull();
      expect(container.textContent?.match(/\$50/g)).toHaveLength(4);
      expect(container.querySelector('em')?.textContent).toContain('$50 award;');
      expect(container.querySelector('strong')?.textContent).toBe('PAYMENTS:');
      expect(container.textContent).toContain('$50 gift card via Amazon');
    });

    it('preserves math alongside currency', () => {
      const { container } = show('Pay $50 each or $100 total. Compute $2 + 2$ and $x^2$.');
      expect(container.textContent).toContain('Pay $50 each or $100 total.');
      expect(container.querySelectorAll('.katex')).toHaveLength(2);
    });

    it('preserves bold currency amounts in the supplier comparison', () => {
      const text = 'The decisive constraint is timing: Verto’s five-week lead time is the only one that meets the campaign launch date. I also checked return-adjusted economics; Verto contributes about **$296,160**, while Halden would contribute about **$323,180** if its US return rate were 5%.';
      const { container } = show(text);
      expect(container.querySelector('.katex')).toBeNull();
      expect(Array.from(container.querySelectorAll('strong'), (node) => node.textContent))
        .toEqual(['$296,160', '$323,180']);
      expect(container.textContent).toContain('$296,160, while Halden would contribute about $323,180 if its US return rate were 5%.');
    });

    it.each(['*$50*', '_$50_', '**$50**', '__$50__', '~~$50~~'])(
      'preserves currency with emphasis: %s',
      (amount) => {
        const { container } = show(`Pay ${amount}, then $100 total. Compute $2 + 2$ and $2_i$.`);
        expect(container.textContent).toContain('Pay $50, then $100 total.');
        expect(container.querySelectorAll('.katex')).toHaveLength(2);
      },
    );

    it('preserves literal dollars in code and escaped amounts', () => {
      const { container } = show('`$50 each` and \\$50 each.\n\n```text\n$100 total\n```');
      expect(container.querySelectorAll('code')[0].textContent).toBe('$50 each');
      expect(container.querySelectorAll('code')[1].textContent).toContain('$100 total');
      expect(container.textContent).not.toContain('\\$');
      expect(container.querySelector('.katex')).toBeNull();
    });
  });
}
