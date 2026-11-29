import { memo, useState, type ReactElement, type ReactNode } from 'react';
import { Icon } from '../../Icon.tsx';

export interface MaterialChannelAccordionProps {
  id: string;
  title: string;
  summary?: string;
  defaultOpen?: boolean;
  children: ReactNode;
}

/** Canal recolhível estilo Enscape para organizar propriedades PBR do material. */
export const MaterialChannelAccordion = memo(function MaterialChannelAccordion({
  id,
  title,
  summary,
  defaultOpen = false,
  children,
}: MaterialChannelAccordionProps): ReactElement {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <section className={`rp-ch${open ? ' is-open' : ''}`} data-channel={id}>
      <button
        type="button"
        className="rp-ch-head"
        aria-expanded={open}
        aria-controls={`rp-ch-body-${id}`}
        onClick={() => setOpen((prev) => !prev)}
      >
        <Icon name={open ? 'chevronDown' : 'chevronRight'} size={13} />
        <span className="rp-ch-title">{title}</span>
        {summary ? <span className="rp-ch-chip">{summary}</span> : null}
      </button>
      {open ? (
        <div id={`rp-ch-body-${id}`} className="rp-ch-body">
          {children}
        </div>
      ) : null}
    </section>
  );
});
