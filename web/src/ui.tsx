import React from 'react';

type Any = any;

export function Group({ label, heading, children }: { label?: string; heading?: Any; children?: React.ReactNode }) {
    return <section className="hx-sec" aria-label={typeof heading === 'string' ? heading : label}>
        <h2 className="hx-sec-h">{typeof heading === 'string' ? heading : label}</h2>
        <div className="hx-sec-b">{children}</div>
    </section>;
}

export function ChoiceRow({ label, options, value, onChange }: { label: string; options: { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
    return <div className="hx-choice" role="radiogroup" aria-label={label}>
        <span className="hx-choice-l">{label}</span>
        <div className="hx-seg">
            {options.map(o => <button type="button" key={o.value} role="radio" aria-checked={o.value === value} className={'hx-seg-b' + (o.value === value ? ' is-on' : '')} onClick={() => onChange(o.value)}>{o.label}</button>)}
        </div>
    </div>;
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
    return <label className="hx-field"><span>{label}</span><input type="text" className="file-field" value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}

export function FileButton({ variant = 'secondary', compact, selected, disabled, onClick, children }: { variant?: string; compact?: boolean; selected?: boolean; disabled?: boolean; onClick?: () => void; children?: React.ReactNode }) {
    return <button type="button" className={'hx-btn' + (selected ? ' is-on' : '')} data-variant={variant} data-compact={compact ? 'true' : undefined} aria-pressed={selected === undefined ? undefined : selected} disabled={disabled} onClick={onClick}>{children}</button>;
}

export function Facts({ items }: { items: { label: string; value: string }[] }) {
    return <dl className="hx-facts">{items.map(i => <div key={i.label}><dt>{i.label}</dt><dd>{i.value}</dd></div>)}</dl>;
}

export function Callout({ title, tone = 'note', children }: { title?: string; tone?: string; children?: React.ReactNode }) {
    return <div className={'hx-callout is-' + tone} role={tone === 'warning' ? 'alert' : 'note'}>{title && <strong>{title}</strong>}<span>{children}</span></div>;
}

export function Caption({ children }: { children?: React.ReactNode }) {
    return <p className="hx-cap">{children}</p>;
}

export function Closing({ children }: { children?: React.ReactNode }) {
    return <p className="hx-closing">{children}</p>;
}

export function CopyButton({ text, label, variant = 'secondary' }: { text: string; label?: string; variant?: string }) {
    const [ok, setOk] = React.useState(false);
    return <button type="button" className="hx-btn" data-variant={variant} onClick={() => { navigator.clipboard?.writeText(text); setOk(true); setTimeout(() => setOk(false), 1500); }}>{ok ? 'Copiado!' : (label ?? 'Copiar')}</button>;
}
