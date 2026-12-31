import { render } from '@testing-library/react';
import { NotificationBubble } from '../renderer/components/NotificationView';
import { TutorMessage } from '../renderer/components/chat/MessageContent';

const learningEnvironment = String.raw`## Learning Environment

For each user \(u\), the agent is provided with warm-up data \(\tau(u)\). At time \(t\), \(s_t\) is the observable context, \(h_t=(s_0,a_0,r_0,\ldots,s_t)\) is the interaction history, and \(a_t\sim\pi_t(\cdot\mid h_t,\tau(u))\) is the proactive action. After receiving user feedback \(r_t\) **[NEEDS DEFINITION]**, the agent may update its model weights or harness state:

\[
\pi_{t+1}
=
\mathcal{U}\!\left(\pi_t,h_t,a_t,r_t,\tau(u)\right),
\]

where \(\mathcal{U}\) is the continual-learning mechanism **[NEEDS DEFINITION]**. The objective is

\[
J_u(\pi)
=
\mathbb{E}
\left[
\sum_{t=0}^{\infty}\gamma^t r_t
\;\middle|\;
\tau(u)
\right],
\]

where \(\gamma\in[0,1)\) is the discount factor.

This formulation makes explicit both **what is provided** and **what can change**.`;

for (const kind of ['chat', 'notification']) {
  describe(`${kind} LaTeX delimiters`, () => {
    const show = (text: string) =>
      render(
        kind === 'chat' ? (
          <TutorMessage text={text} />
        ) : (
          <NotificationBubble message={text} expanded />
        ),
      );

    it('renders the inline and display equations alongside Markdown', () => {
      const { container } = show(learningEnvironment);
      expect(container.querySelector('h2')?.textContent).toBe(
        'Learning Environment',
      );
      expect(container.querySelectorAll('.katex-display')).toHaveLength(2);
      expect(container.querySelectorAll('.katex')).toHaveLength(11);
      expect(container.querySelector('.katex-error')).toBeNull();
      expect(container.querySelectorAll('strong')).toHaveLength(4);
      expect(
        container.querySelectorAll('.katex-display annotation')[1]?.textContent,
      ).toContain(String.raw`\;\middle|\;`);
    });

    it('keeps code literal while mixing currencies and both math syntaxes', () => {
      const { container } = show(
        'Pay **$50** or **$100**. \\(2 + 2\\) and $x^2$.\n\n\\[x=y\\]\n\n`\\(x\\)`\n\n```tex\n\\[y\\]\n```',
      );
      expect(container.querySelectorAll('.katex')).toHaveLength(3);
      expect(container.querySelectorAll('.katex-display')).toHaveLength(1);
      expect(container.textContent).toContain('Pay $50 or $100.');
      expect(container.querySelectorAll('code')[0].textContent).toBe('\\(x\\)');
      expect(container.querySelectorAll('code')[1].textContent).toContain(
        '\\[y\\]',
      );
    });
  });
}
