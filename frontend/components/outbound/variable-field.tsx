/**
 * An input or textarea that suggests variables as you type: "{" opens the
 * list at the caret, typing filters it, Enter or Tab puts the variable in.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { Building2, CornerDownLeft, Sparkles, User, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { VARIABLES, type Variable, type VariableGroup } from "@/lib/sequencePlan";

export const GROUP_ICON: Record<VariableGroup, typeof User> = {
  Prospect: UserRound,
  Company: Building2,
  You: User,
  Quill: Sparkles,
};

/** Where the caret is inside the field, in px from the field's top-left. */
function caretXY(el: HTMLInputElement | HTMLTextAreaElement, pos: number): { x: number; y: number; line: number } {
  const style = window.getComputedStyle(el);
  const mirror = document.createElement("div");
  for (const p of [
    "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "fontFamily", "fontSize", "fontWeight", "fontStyle", "letterSpacing", "lineHeight",
    "textTransform", "wordSpacing", "tabSize",
  ] as const) {
    (mirror.style as unknown as Record<string, string>)[p] = style[p] as string;
  }
  mirror.style.position = "absolute";
  mirror.style.visibility = "hidden";
  mirror.style.top = "0";
  mirror.style.left = "-9999px";
  mirror.style.whiteSpace = el.tagName === "INPUT" ? "pre" : "pre-wrap";
  mirror.style.overflowWrap = "break-word";
  mirror.textContent = el.value.slice(0, pos);
  const mark = document.createElement("span");
  mark.textContent = "\u200b";
  mirror.appendChild(mark);
  document.body.appendChild(mirror);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4;
  const x = mark.offsetLeft - el.scrollLeft;
  const y = mark.offsetTop - el.scrollTop;
  document.body.removeChild(mirror);
  return { x, y, line: lineHeight };
}

/** The "{" being typed right before the caret, and what's typed after it. */
function openToken(value: string, caret: number): { start: number; query: string } | null {
  const m = value.slice(0, caret).match(/\{\{?([A-Za-z_]*)$/);
  if (!m || m.index === undefined) return null;
  return { start: m.index, query: m[1].toLowerCase() };
}

function matches(v: Variable, q: string) {
  if (!q) return true;
  const label = v.label.toLowerCase().replace(/\s+/g, "_");
  return v.key.includes(q) || label.includes(q) || v.label.toLowerCase().startsWith(q.replace(/_/g, " "));
}

export type VariableFieldHandle = {
  /** Put a variable at the caret (or over the selection). */
  insert: (key: string) => void;
  focus: () => void;
};

type Props = {
  multiline?: boolean;
  channel: "email" | "linkedin";
  value: string;
  onChange: (next: string) => void;
  onFocus?: () => void;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  invalid?: boolean;
};

export const VariableField = forwardRef<VariableFieldHandle, Props>(function VariableField(
  { multiline, channel, value, onChange, onFocus, placeholder, className, style, invalid },
  ref,
) {
  const el = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  const [menu, setMenu] = useState<{ start: number; query: string; x: number; y: number } | null>(null);
  const [active, setActive] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  const options = useMemo(() => (menu ? VARIABLES[channel].filter((v) => matches(v, menu.query)) : []), [menu, channel]);
  useEffect(() => setActive(0), [menu?.query]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const place = useCallback((next: string, caret: number) => {
    onChange(next);
    requestAnimationFrame(() => {
      el.current?.focus();
      el.current?.setSelectionRange(caret, caret);
    });
  }, [onChange]);

  const refresh = useCallback(() => {
    const node = el.current;
    if (!node || node.selectionStart !== node.selectionEnd) return setMenu(null);
    const caret = node.selectionStart ?? node.value.length;
    const tok = openToken(node.value, caret);
    if (!tok) return setMenu(null);
    const at = caretXY(node, tok.start);
    setMenu({ ...tok, x: Math.max(0, Math.min(at.x, node.clientWidth - 260)), y: at.y + at.line + 4 });
  }, []);

  const choose = (v: Variable) => {
    const node = el.current;
    if (!node || !menu) return;
    const caret = node.selectionStart ?? node.value.length;
    // Swallow a "}" already sitting after the caret so it doesn't double up.
    let after = node.value.slice(caret);
    after = after.replace(/^[A-Za-z_]*\}{0,2}/, "");
    const token = `{${v.key}}`;
    place(node.value.slice(0, menu.start) + token + after, menu.start + token.length);
    setMenu(null);
  };

  useImperativeHandle(ref, () => ({
    insert: (key: string) => {
      const node = el.current;
      const start = node?.selectionStart ?? value.length;
      const end = node?.selectionEnd ?? value.length;
      const token = `{${key}}`;
      place(value.slice(0, start) + token + value.slice(end), start + token.length);
    },
    focus: () => el.current?.focus(),
  }), [place, value]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (!menu || !options.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % options.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + options.length) % options.length);
    } else if (e.key === "Enter" || e.key === "Tab") {
      e.preventDefault();
      choose(options[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setMenu(null);
    }
  };

  const common = {
    ref: el,
    value,
    placeholder,
    style,
    onChange: (e: { target: { value: string } }) => {
      onChange(e.target.value);
      requestAnimationFrame(refresh);
    },
    onKeyDown,
    onKeyUp: (e: KeyboardEvent) => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) refresh();
    },
    onClick: refresh,
    onFocus,
    onBlur: () => setTimeout(() => setMenu(null), 120),
    onScroll: () => menu && refresh(),
    spellCheck: true,
    className: cn(className, invalid && "text-gray-950"),
    "aria-autocomplete": "list" as const,
    "aria-expanded": !!menu,
  };

  // Group the list the way the catalog does, keeping keyboard order flat.
  let i = -1;
  const groups = (["Prospect", "Company", "Quill", "You"] as VariableGroup[])
    .map((g) => ({ g, items: options.filter((o) => o.group === g) }))
    .filter((x) => x.items.length);
  const flat = groups.flatMap((x) => x.items);

  return (
    <div className="relative">
      {multiline ? <textarea {...common} /> : <input {...common} />}
      {menu ? (
        <div
          ref={listRef}
          role="listbox"
          className="absolute z-50 w-[260px] overflow-hidden rounded-xl border border-gray-200 bg-white shadow-[0_16px_40px_-16px_rgba(15,26,18,0.35)] dark:border-border dark:bg-card"
          style={{ left: menu.x, top: menu.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="flex items-center justify-between border-b border-gray-100 px-3 py-1.5 text-[10px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:border-border">
            <span>{menu.query ? `Variables matching “${menu.query}”` : "Insert a variable"}</span>
            <span className="flex items-center gap-1 normal-case tracking-normal"><CornerDownLeft className="h-3 w-3" /> to add</span>
          </div>
          {flat.length ? (
            <div className="max-h-64 overflow-y-auto py-1">
              {groups.map(({ g, items }) => {
                const Icon = GROUP_ICON[g];
                return (
                  <div key={g}>
                    <p className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-gray-400">{g === "Quill" ? "Written by Quill" : g}</p>
                    {items.map((v) => {
                      i += 1;
                      const idx = i;
                      return (
                        <button
                          key={v.key}
                          type="button"
                          role="option"
                          aria-selected={idx === active}
                          data-i={idx}
                          onMouseEnter={() => setActive(idx)}
                          onClick={() => choose(v)}
                          className={cn("flex w-full items-center gap-2.5 px-3 py-1.5 text-left", idx === active ? "bg-[#eef8d0] dark:bg-white/10" : "")}
                        >
                          <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-md", g === "Quill" ? "bg-violet-100 text-violet-700" : "bg-gray-100 text-gray-600 dark:bg-muted dark:text-foreground")}>
                            <Icon className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-baseline justify-between gap-2">
                              <span className="text-[13px] font-medium text-gray-950 dark:text-foreground">{v.label}</span>
                              <span className="truncate font-mono text-[10px] text-gray-400">{`{${v.key}}`}</span>
                            </span>
                            <span className="block truncate text-[11px] text-gray-500">{v.hint ?? `e.g. ${v.sample}`}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="px-3 py-3 text-xs text-gray-500">No variable called “{menu.query}”. Press Esc to keep typing.</p>
          )}
        </div>
      ) : null}
    </div>
  );
});
