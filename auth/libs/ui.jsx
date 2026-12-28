// Stand-ins for the shadcn/ui components that Claude and ChatGPT import from "@/components/ui/…". Same names and props for
// what they usually use, written small, with no Radix. Every "@/components/ui/…" path is this one file.
import * as React from 'react';
import { createPortal } from 'react-dom';
import { cva } from 'class-variance-authority';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export const cn = (...a) => twMerge(clsx(a));
const box = (Tag, base, name) => { const C = React.forwardRef(({ className, ...p }, ref) => <Tag ref={ref} className={cn(base, className)} {...p} />); C.displayName = name; return C; };
/** A value the page may hold itself (value, onChange) or leave to the component (defaultValue). */
function useValue(value, initial, onChange) {
  const [own, setOwn] = React.useState(initial), now = value === undefined ? own : value;
  return [now, (v) => { if (value === undefined) setOwn(v); onChange?.(v); }];
}
/** asChild: give the look to the child instead of an element of our own. */
const as = (asChild, Tag, props) => (asChild && React.isValidElement(props.children)
  ? React.cloneElement(props.children, { ...props, children: props.children.props.children, className: cn(props.className, props.children.props.className), onClick: (e) => { props.children.props.onClick?.(e); props.onClick?.(e); } })
  : <Tag {...props} />);

export const buttonVariants = cva('inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:pointer-events-none disabled:opacity-50', {
  variants: {
    variant: { default: 'bg-slate-900 text-white hover:bg-slate-800', destructive: 'bg-red-600 text-white hover:bg-red-700', outline: 'border border-slate-200 bg-white text-slate-900 hover:bg-slate-100', secondary: 'bg-slate-100 text-slate-900 hover:bg-slate-200', ghost: 'hover:bg-slate-100', link: 'text-slate-900 underline-offset-4 hover:underline' },
    size: { default: 'h-10 px-4 py-2', sm: 'h-9 rounded-md px-3', lg: 'h-11 rounded-md px-8', icon: 'h-10 w-10' },
  }, defaultVariants: { variant: 'default', size: 'default' },
});
export const Button = React.forwardRef(({ className, variant, size, asChild, ...p }, ref) => as(asChild, 'button', { ref, className: cn(buttonVariants({ variant, size }), className), ...p }));

export const Card = box('div', 'rounded-lg border border-slate-200 bg-white text-slate-950 shadow-sm', 'Card');
export const CardHeader = box('div', 'flex flex-col space-y-1.5 p-6', 'CardHeader');
export const CardTitle = box('h3', 'text-2xl font-semibold leading-none tracking-tight', 'CardTitle');
export const CardDescription = box('p', 'text-sm text-slate-500', 'CardDescription');
export const CardContent = box('div', 'p-6 pt-0', 'CardContent');
export const CardFooter = box('div', 'flex items-center p-6 pt-0', 'CardFooter');

const FIELD = 'w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm text-slate-950 placeholder:text-slate-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400 disabled:cursor-not-allowed disabled:opacity-50';
export const Input = box('input', `flex h-10 ${FIELD}`, 'Input');
export const Textarea = box('textarea', `flex min-h-[80px] ${FIELD}`, 'Textarea');
export const Label = box('label', 'text-sm font-medium leading-none', 'Label');
export const badgeVariants = cva('inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold', { variants: { variant: { default: 'border-transparent bg-slate-900 text-white', secondary: 'border-transparent bg-slate-100 text-slate-900', destructive: 'border-transparent bg-red-600 text-white', outline: 'border-slate-200 text-slate-950' } }, defaultVariants: { variant: 'default' } });
export const Badge = ({ className, variant, ...p }) => <div className={cn(badgeVariants({ variant }), className)} {...p} />;
export const Alert = ({ className, variant, ...p }) => <div role="alert" className={cn('relative w-full rounded-lg border p-4 [&>svg~*]:pl-7 [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4', variant === 'destructive' ? 'border-red-300 text-red-700' : 'border-slate-200 text-slate-950', className)} {...p} />;
export const AlertTitle = box('h5', 'mb-1 font-medium leading-none tracking-tight', 'AlertTitle');
export const AlertDescription = box('div', 'text-sm', 'AlertDescription');
export const Separator = ({ className, orientation = 'horizontal', decorative, ...p }) => <div role="separator" className={cn('shrink-0 bg-slate-200', orientation === 'vertical' ? 'h-full w-px' : 'h-px w-full', className)} {...p} />;
export const Skeleton = box('div', 'animate-pulse rounded-md bg-slate-100', 'Skeleton');
export const ScrollArea = box('div', 'relative overflow-auto', 'ScrollArea');
export const ScrollBar = () => null;
export const Progress = ({ className, value = 0, max = 100, ...p }) => <div role="progressbar" aria-valuenow={value ?? 0} aria-valuemax={max} className={cn('relative h-4 w-full overflow-hidden rounded-full bg-slate-100', className)} {...p}><div className="h-full bg-slate-900 transition-all" style={{ width: `${Math.max(0, Math.min(100, ((value ?? 0) / max) * 100))}%` }} /></div>;

export const Switch = ({ className, checked, defaultChecked = false, onCheckedChange, ...p }) => {
  const [on, set] = useValue(checked, defaultChecked, onCheckedChange);
  return <button type="button" role="switch" aria-checked={!!on} onClick={() => set(!on)} className={cn('inline-flex h-6 w-11 shrink-0 items-center rounded-full border-2 border-transparent transition-colors', on ? 'bg-slate-900' : 'bg-slate-200', className)} {...p}><span className={cn('block h-5 w-5 rounded-full bg-white shadow transition-transform', on ? 'translate-x-5' : 'translate-x-0')} /></button>;
};
export const Checkbox = ({ className, checked, defaultChecked = false, onCheckedChange, ...p }) => {
  const [on, set] = useValue(checked, defaultChecked, onCheckedChange);
  return <button type="button" role="checkbox" aria-checked={on === 'indeterminate' ? 'mixed' : !!on} onClick={() => set(on !== true)} className={cn('h-4 w-4 shrink-0 rounded-sm border border-slate-900 text-[10px] leading-none', on ? 'bg-slate-900 text-white' : 'bg-white', className)} {...p}>{on === 'indeterminate' ? '–' : on ? '✓' : ''}</button>;
};
export const Slider = ({ className, value, defaultValue = [0], onValueChange, onValueCommit, min = 0, max = 100, step = 1, ...p }) => {
  const [now, set] = useValue(value, defaultValue, onValueChange);
  return <div className={cn('flex w-full items-center gap-2', className)}>{now.map((v, i) => <input key={i} type="range" min={min} max={max} step={step} value={v} onChange={(e) => set(now.map((x, j) => (j === i ? Number(e.target.value) : x)))} onPointerUp={() => onValueCommit?.(now)} className="w-full accent-slate-900" {...p} />)}</div>;
};

const Group = React.createContext(null);
export const RadioGroup = ({ className, value, defaultValue = '', onValueChange, name, ...p }) => { const [now, set] = useValue(value, defaultValue, onValueChange), id = React.useId(); return <Group.Provider value={{ now, set, name: name || id }}><div role="radiogroup" className={cn('grid gap-2', className)} {...p} /></Group.Provider>; };
export const RadioGroupItem = ({ className, value, ...p }) => { const g = React.useContext(Group); return <input type="radio" name={g.name} checked={g.now === value} onChange={() => g.set(value)} className={cn('h-4 w-4 accent-slate-900', className)} {...p} />; };

const TabsAt = React.createContext(null);
export const Tabs = ({ className, value, defaultValue = '', onValueChange, ...p }) => { const [now, set] = useValue(value, defaultValue, onValueChange); return <TabsAt.Provider value={{ now, set }}><div className={className} {...p} /></TabsAt.Provider>; };
export const TabsList = (p) => <div role="tablist" {...p} className={cn('inline-flex h-10 items-center justify-center rounded-md bg-slate-100 p-1 text-slate-500', p.className)} />;
export const TabsTrigger = ({ className, value, ...p }) => { const t = React.useContext(TabsAt), on = t.now === value; return <button type="button" role="tab" aria-selected={on} data-state={on ? 'active' : 'inactive'} onClick={() => t.set(value)} className={cn('inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all disabled:opacity-50', on && 'bg-white text-slate-950 shadow-sm', className)} {...p} />; };
export const TabsContent = ({ className, value, ...p }) => (React.useContext(TabsAt).now === value ? <div role="tabpanel" className={cn('mt-2', className)} {...p} /> : null);

// Select is drawn with the browser's own <select>: its items are read out of the children.
const textOf = (n) => (n === null || n === undefined || typeof n === 'boolean' ? '' : typeof n === 'object' ? (Array.isArray(n) ? n.map(textOf).join('') : textOf(n.props?.children)) : String(n));
const every = (children, fn) => React.Children.forEach(children, (c) => { if (React.isValidElement(c)) { fn(c); every(c.props.children, fn); } });
export const SelectTrigger = () => null, SelectValue = () => null, SelectContent = () => null, SelectItem = () => null, SelectGroup = () => null, SelectLabel = () => null, SelectSeparator = () => null;
export const Select = ({ value, defaultValue = '', onValueChange, children, disabled, name }) => {
  const [now, set] = useValue(value, defaultValue, onValueChange), items = []; let look = {}, hint = '';
  every(children, (c) => { if (c.type === SelectItem) items.push(c.props); if (c.type === SelectTrigger) look = c.props; if (c.type === SelectValue) hint = c.props.placeholder || ''; });
  return <select name={name} id={look.id} aria-label={look['aria-label']} disabled={disabled} value={now} onChange={(e) => set(e.target.value)} className={cn(`h-10 ${FIELD}`, look.className)}>{items.some((i) => i.value === now) ? null : <option value={now} disabled>{hint}</option>}{items.map((i) => <option key={i.value} value={i.value} disabled={i.disabled}>{textOf(i.children)}</option>)}</select>;
};

const Open = React.createContext(null);
export const Dialog = ({ open, defaultOpen = false, onOpenChange, children }) => { const [now, set] = useValue(open, defaultOpen, onOpenChange); return <Open.Provider value={{ now, set }}>{children}</Open.Provider>; };
export const DialogTrigger = ({ asChild, ...p }) => { const o = React.useContext(Open); return as(asChild, 'button', { ...p, onClick: () => o.set(true) }); };
export const DialogClose = ({ asChild, ...p }) => { const o = React.useContext(Open); return as(asChild, 'button', { ...p, onClick: () => o.set(false) }); };
export const DialogContent = ({ className, children, ...p }) => {
  const o = React.useContext(Open);
  React.useEffect(() => { if (!o.now) return; const f = (e) => e.key === 'Escape' && o.set(false); addEventListener('keydown', f); return () => removeEventListener('keydown', f); }, [o.now]);
  return o.now ? createPortal(<div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={(e) => e.target === e.currentTarget && o.set(false)}><div role="dialog" aria-modal="true" className={cn('relative grid max-h-full w-full max-w-lg gap-4 overflow-auto rounded-lg border border-slate-200 bg-white p-6 text-slate-950 shadow-lg', className)} {...p}>{children}<button type="button" aria-label="Close" className="absolute right-4 top-4 opacity-70 hover:opacity-100" onClick={() => o.set(false)}>✕</button></div></div>, document.body) : null;
};
export const DialogHeader = box('div', 'flex flex-col space-y-1.5', 'DialogHeader');
export const DialogFooter = box('div', 'flex justify-end gap-2', 'DialogFooter');
export const DialogTitle = box('h2', 'text-lg font-semibold leading-none tracking-tight', 'DialogTitle');
export const DialogDescription = box('p', 'text-sm text-slate-500', 'DialogDescription');

const Fold = React.createContext(null), FoldItem = React.createContext('');
export const Accordion = ({ className, type = 'single', collapsible = true, value, defaultValue, onValueChange, ...p }) => {
  const many = type === 'multiple', [now, set] = useValue(value, defaultValue ?? (many ? [] : ''), onValueChange);
  return <Fold.Provider value={{ has: (v) => (many ? now.includes(v) : now === v), flip: (v) => set(many ? (now.includes(v) ? now.filter((x) => x !== v) : [...now, v]) : now === v && collapsible ? '' : v) }}><div className={className} {...p} /></Fold.Provider>;
};
export const AccordionItem = ({ className, value, ...p }) => <FoldItem.Provider value={value}><div className={cn('border-b border-slate-200', className)} {...p} /></FoldItem.Provider>;
export const AccordionTrigger = ({ className, children, ...p }) => { const f = React.useContext(Fold), v = React.useContext(FoldItem); return <button type="button" aria-expanded={f.has(v)} onClick={() => f.flip(v)} className={cn('flex w-full items-center justify-between py-4 text-left font-medium', className)} {...p}>{children}<span aria-hidden="true">{f.has(v) ? '−' : '+'}</span></button>; };
export const AccordionContent = ({ className, ...p }) => { const f = React.useContext(Fold), v = React.useContext(FoldItem); return f.has(v) ? <div className={cn('pb-4 text-sm', className)} {...p} /> : null; };

export const TooltipProvider = ({ children }) => children, Tooltip = ({ children }) => <span className="group relative inline-flex">{children}</span>;
export const TooltipTrigger = ({ asChild, ...p }) => as(asChild, 'button', p);
export const TooltipContent = ({ className, side, sideOffset, ...p }) => <span role="tooltip" className={cn('pointer-events-none absolute bottom-full left-1/2 z-50 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-slate-900 px-3 py-1.5 text-xs text-white group-hover:block', className)} {...p} />;

export const Table = ({ className, ...p }) => <div className="relative w-full overflow-auto"><table className={cn('w-full caption-bottom text-sm', className)} {...p} /></div>;
export const TableHeader = box('thead', '[&_tr]:border-b', 'TableHeader');
export const TableBody = box('tbody', '[&_tr:last-child]:border-0', 'TableBody');
export const TableFooter = box('tfoot', 'border-t bg-slate-50 font-medium', 'TableFooter');
export const TableRow = box('tr', 'border-b border-slate-200 hover:bg-slate-50', 'TableRow');
export const TableHead = box('th', 'h-12 px-4 text-left align-middle font-medium text-slate-500', 'TableHead');
export const TableCell = box('td', 'p-4 align-middle', 'TableCell');
export const TableCaption = box('caption', 'mt-4 text-sm text-slate-500', 'TableCaption');
export const Avatar = box('span', 'relative flex h-10 w-10 shrink-0 overflow-hidden rounded-full', 'Avatar');
export const AvatarImage = (p) => <img {...p} className={cn('aspect-square h-full w-full', p.className)} />;
export const AvatarFallback = box('span', 'flex h-full w-full items-center justify-center rounded-full bg-slate-100', 'AvatarFallback');
