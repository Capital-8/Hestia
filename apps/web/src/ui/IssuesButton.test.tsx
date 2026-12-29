import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { IssuesButton } from './IssuesButton.tsx';

it('antes de conferir o modelo, o rodapé não afirma "sem avisos"', () => {
  const html = renderToStaticMarkup(<IssuesButton />);
  expect(html).toContain('Conferindo…');
  expect(html).not.toContain('sem avisos');
});
