// @ts-nocheck
"use client";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Link as TiptapLink } from "@tiptap/extension-link";
import { Placeholder } from "@tiptap/extension-placeholder";
import { TextSelection } from "@tiptap/pm/state";
import {
  useEffect,
  useRef,
  useState,
  useMemo,
  forwardRef,
  useImperativeHandle,
  type ReactNode,
} from "react";
import {
  Bold,
  Italic,
  List,
  ListOrdered,
  Link as LinkIcon,
  Heading1,
  Heading2,
  Heading3,
  Undo,
  Redo,
  Code,
  FileText,
  Type,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Toggle } from "@/components/ui/toggle";
import { Separator } from "@/components/ui/separator";
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { prettyPrintHtml } from "@/lib/prettyHtml";

function normalizeLinkUrl(raw: string): string {
  const url = (raw || "").trim();
  if (!url) return "";
  // Merge-field hrefs must stay as-is (e.g. {lead_url}).
  if (/^\{[a-zA-Z_][\w]*\}$/.test(url)) return url;
  if (/^(https?:\/\/|mailto:|tel:)/i.test(url)) return url;
  // Relative app paths / protocol-relative
  if (url.startsWith("/") || url.startsWith("#")) return url;
  return `https://${url}`;
}

export type EditorMode = "rich" | "html" | "text";

interface TemplateEditorProps {
  content: string;
  onChange: (html: string) => void;
  placeholder?: string;
  className?: string;
  mode?: EditorMode;
  onModeChange?: (mode: EditorMode) => void;
  variables?: Array<{ key: string; label?: string; description?: string }>;
  /** Show send-time unsubscribe footer preview under the editor. Default true. */
  showUnsubscribePreview?: boolean;
  /** Extra content added when sending (e.g. a signature), shown above unsubscribe. */
  sendTimePreview?: ReactNode;
}

type VariableOption = {
  key: string;
  label: string;
  description?: string;
};

function escapeHtmlText(text: string): string {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<\/li>/gi, "\n")
    .replace(/<\/h[1-6]>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim();
}

/** Plain text → HTML, preserving blank lines and multiple spaces. */
function textToHtml(text: string): string {
  return String(text || "")
    .split("\n")
    .map((line) => {
      if (!line) return "<p></p>";
      const escaped = escapeHtmlText(line)
        // Keep runs of spaces visible in HTML / TipTap.
        .replace(/ {2}/g, " &nbsp;");
      return `<p>${escaped}</p>`;
    })
    .join("");
}

/** Never navigate from the composer — strip target and keep href editable only. */
const EditorLink = TiptapLink.extend({
  inclusive: false,
  addAttributes() {
    return {
      ...this.parent?.(),
      // Ignore target="_blank" from saved HTML so clicks can't open a new tab.
      target: {
        default: null,
        parseHTML: () => null,
        renderHTML: () => ({}),
      },
    };
  },
}).configure({
  openOnClick: false,
  autolink: false,
  linkOnPaste: true,
  HTMLAttributes: {
    class: "text-primary underline cursor-pointer",
    rel: "noopener noreferrer nofollow",
  },
});

const MODES: { value: EditorMode; label: string; icon: React.ReactNode }[] = [
  { value: "rich", label: "Rich Text", icon: <Bold className="h-3.5 w-3.5" /> },
  { value: "html", label: "HTML", icon: <Code className="h-3.5 w-3.5" /> },
  {
    value: "text",
    label: "Plain Text",
    icon: <FileText className="h-3.5 w-3.5" />,
  },
];

const TemplateEditor = forwardRef<any, TemplateEditorProps>(
  (
    {
      content,
      onChange,
      placeholder = "Start writing your email...",
      className,
      mode: modeProp,
      onModeChange,
      variables = [],
      showUnsubscribePreview = true,
      sendTimePreview = null,
    },
    ref,
  ) => {
    // Allow controlled or uncontrolled mode
    const [internalMode, setInternalMode] = useState<EditorMode>("rich");
    const mode = modeProp ?? internalMode;
    const setMode = onModeChange ?? setInternalMode;

    // Raw textarea value for html / text modes
    const [rawValue, setRawValue] = useState(content ?? "");
    // Track whether rawValue has been committed back to parent
    // Snapshot rich HTML when leaving rich/html so unedited plain/html round-trips restore it.
    const richHtmlSnapshotRef = useRef(null);
    const derivedPlainRef = useRef(null);
    const derivedPrettyHtmlRef = useRef(null);
    const committedRef = useRef(content ?? "");
    const editorContainerRef = useRef<HTMLDivElement | null>(null);
    const [suggestOpen, setSuggestOpen] = useState(false);
    const [suggestQuery, setSuggestQuery] = useState("");
    const [suggestIndex, setSuggestIndex] = useState(0);
    const [suggestPosition, setSuggestPosition] = useState({ left: 0, top: 0 });
    const [linkOpen, setLinkOpen] = useState(false);
    const [linkUrl, setLinkUrl] = useState("");
    const [linkText, setLinkText] = useState("");
    const [linkNeedsText, setLinkNeedsText] = useState(false);
    /** Viewport rect for floating the link popover near clicked text (null = toolbar). */
    const [linkAnchorRect, setLinkAnchorRect] = useState(null);
    const linkUrlRef = useRef(null);
    const linkTextRef = useRef(null);

    const variableOptions = useMemo<VariableOption[]>(
      () =>
        (variables || [])
          .filter((v) => v?.key)
          .map((v) => ({
            key: String(v.key),
            label: String(v.label || v.key),
            description: v.description ? String(v.description) : "",
          })),
      [variables],
    );

    const filteredSuggestions = useMemo(() => {
      const query = suggestQuery.trim().toLowerCase();
      if (!query) return variableOptions.slice(0, 8);
      return variableOptions
        .filter(
          (v) =>
            v.key.toLowerCase().includes(query) ||
            v.label.toLowerCase().includes(query),
        )
        .slice(0, 8);
    }, [variableOptions, suggestQuery]);

    const closeSuggestions = () => {
      setSuggestOpen(false);
      setSuggestQuery("");
      setSuggestIndex(0);
    };

    const getVariableTokenAtCursor = (editorInstance) => {
      const { from } = editorInstance.state.selection;
      const start = Math.max(1, from - 120);
      const before = editorInstance.state.doc.textBetween(start, from, "\n", "\0");
      const match = before.match(/\{([a-zA-Z0-9_]*)$/);
      if (!match) return null;
      const query = match[1] || "";
      return {
        query,
        from: from - query.length - 1,
        to: from,
      };
    };

    const updateSuggestionsFromEditor = (editorInstance) => {
      if (mode !== "rich" || !editorInstance || variableOptions.length === 0) {
        closeSuggestions();
        return;
      }
      const token = getVariableTokenAtCursor(editorInstance);
      if (!token) {
        closeSuggestions();
        return;
      }
      const coords = editorInstance.view.coordsAtPos(editorInstance.state.selection.from);
      const host = editorContainerRef.current?.getBoundingClientRect();
      if (host) {
        setSuggestPosition({
          left: Math.max(8, coords.left - host.left),
          top: Math.max(8, coords.bottom - host.top + 6),
        });
      }
      setSuggestQuery(token.query);
      setSuggestOpen(true);
    };

    const insertVariableFromSuggestion = (variableKey: string) => {
      if (!editor) return;
      const token = getVariableTokenAtCursor(editor);
      if (!token) return;
      editor
        .chain()
        .focus()
        .insertContentAt(
          { from: token.from, to: token.to },
          `{${variableKey}}`,
        )
        .run();
      closeSuggestions();
    };

    const extensions = useMemo(
      () => [
        StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
        EditorLink,
        Placeholder.configure({ placeholder }),
      ],
      [placeholder],
    );

    const editor = useEditor({
      immediatelyRender: false,
      extensions,
      content,
      editorProps: {
        attributes: {
          class:
            "email-template-editor max-w-none min-h-[300px] p-4 focus:outline-none text-sm leading-relaxed text-foreground",
        },
        handleDOMEvents: {
          click: (view, event) => {
            const anchor = event.target?.closest?.("a");
            if (!anchor || !view.dom.contains(anchor)) return false;
            event.preventDefault();
            event.stopPropagation();
            try {
              const pos = view.posAtDOM(anchor, 0);
              if (typeof pos === "number") {
                const $pos = view.state.doc.resolve(pos);
                view.dispatch(
                  view.state.tr.setSelection(TextSelection.near($pos)),
                );
              }
            } catch {
              /* ignore */
            }
            setLinkNeedsText(false);
            setLinkText(anchor.textContent || "");
            setLinkUrl(anchor.getAttribute("href") || "");
            try {
              const rect = anchor.getBoundingClientRect();
              setLinkAnchorRect({
                top: rect.bottom,
                left: rect.left,
                width: Math.max(rect.width, 8),
                height: 1,
              });
            } catch {
              setLinkAnchorRect(null);
            }
            setLinkOpen(true);
            return true;
          },
          mousedown: (view, event) => {
            const anchor = event.target?.closest?.("a");
            if (!anchor || !view.dom.contains(anchor)) return false;
            // Block primary / middle-click navigation before the browser acts.
            if (event.button === 0 || event.button === 1) {
              event.preventDefault();
            }
            return false;
          },
          auxclick: (view, event) => {
            const anchor = event.target?.closest?.("a");
            if (!anchor || !view.dom.contains(anchor)) return false;
            event.preventDefault();
            event.stopPropagation();
            return true;
          },
        },
        handleKeyDown: (_view, event) => {
          if (!suggestOpen || mode !== "rich") return false;
          if (!filteredSuggestions.length) return false;
          if (event.key === "ArrowDown") {
            event.preventDefault();
            setSuggestIndex((prev) => (prev + 1) % filteredSuggestions.length);
            return true;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            setSuggestIndex(
              (prev) =>
                (prev - 1 + filteredSuggestions.length) %
                filteredSuggestions.length,
            );
            return true;
          }
          if (event.key === "Enter" || event.key === "Tab") {
            event.preventDefault();
            const selected =
              filteredSuggestions[
                Math.max(
                  0,
                  Math.min(suggestIndex, filteredSuggestions.length - 1),
                )
              ];
            if (selected) {
              insertVariableFromSuggestion(selected.key);
            }
            return true;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            closeSuggestions();
            return true;
          }
          return false;
        },
      },
      onUpdate: ({ editor: ed }) => {
        if (mode === "rich") {
          onChange(ed.getHTML());
          updateSuggestionsFromEditor(ed);
        }
      },
      onSelectionUpdate: ({ editor: ed }) => {
        updateSuggestionsFromEditor(ed);
      },
      onBlur: () => closeSuggestions(),
    });

    useEffect(() => {
      if (!suggestOpen) return;
      if (!filteredSuggestions.length) {
        closeSuggestions();
        return;
      }
      if (suggestIndex >= filteredSuggestions.length) {
        setSuggestIndex(0);
      }
    }, [filteredSuggestions, suggestIndex, suggestOpen]);

    // Expose methods via ref
    useImperativeHandle(ref, () => ({
      insertContent: (text: string) => {
        if (mode === "rich") {
          editor?.commands.insertContent(text);
        } else {
          // Insert at cursor position in textarea
          setRawValue((prev) => {
            const newVal = prev + text;
            const finalVal = mode === "text" ? newVal : newVal;
            onChange(mode === "text" ? textToHtml(finalVal) : finalVal);
            return newVal;
          });
        }
      },
      getHTML: () => {
        if (mode === "rich") return editor?.getHTML();
        if (mode === "html") {
          if (
            richHtmlSnapshotRef.current &&
            derivedPrettyHtmlRef.current != null &&
            rawValue === derivedPrettyHtmlRef.current
          ) {
            return richHtmlSnapshotRef.current;
          }
          return rawValue;
        }
        if (
          richHtmlSnapshotRef.current &&
          derivedPlainRef.current != null &&
          rawValue === derivedPlainRef.current
        ) {
          return richHtmlSnapshotRef.current;
        }
        return textToHtml(rawValue);
      },
    }));

    // Sync external content changes into rich editor
    useEffect(() => {
      if (mode === "rich" && editor && content !== editor.getHTML()) {
        editor.commands.setContent(content, false);
      }
    }, [content, editor, mode]);

    // When switching modes, convert content appropriately.
    // If the user didn't edit plain/HTML after leaving rich, restore the rich snapshot
    // so bold/links/line breaks are not destroyed by a lossy round-trip.
    const handleModeSwitch = (newMode: EditorMode) => {
      if (newMode === mode) return;

      if (mode === "rich") {
        const html = editor?.getHTML() ?? content ?? "";
        richHtmlSnapshotRef.current = html;
        if (newMode === "html") {
          const pretty = prettyPrintHtml(html);
          derivedPrettyHtmlRef.current = pretty;
          derivedPlainRef.current = null;
          setRawValue(pretty);
        } else {
          const plain = stripHtml(html);
          derivedPlainRef.current = plain;
          derivedPrettyHtmlRef.current = null;
          setRawValue(plain);
        }
      } else if (mode === "html") {
        if (newMode === "rich") {
          const unchanged =
            richHtmlSnapshotRef.current &&
            derivedPrettyHtmlRef.current != null &&
            rawValue === derivedPrettyHtmlRef.current;
          const html = unchanged ? richHtmlSnapshotRef.current : rawValue;
          editor?.commands.setContent(html, false);
          onChange(html);
          richHtmlSnapshotRef.current = html;
        } else {
          // html → text
          if (
            richHtmlSnapshotRef.current &&
            derivedPrettyHtmlRef.current != null &&
            rawValue === derivedPrettyHtmlRef.current
          ) {
            const plain = stripHtml(richHtmlSnapshotRef.current);
            derivedPlainRef.current = plain;
            setRawValue(plain);
          } else {
            richHtmlSnapshotRef.current = rawValue;
            const plain = stripHtml(rawValue);
            derivedPlainRef.current = plain;
            setRawValue(plain);
          }
          derivedPrettyHtmlRef.current = null;
        }
      } else {
        // text → …
        const unchanged =
          richHtmlSnapshotRef.current &&
          derivedPlainRef.current != null &&
          rawValue === derivedPlainRef.current;
        const html = unchanged
          ? richHtmlSnapshotRef.current
          : textToHtml(rawValue);
        if (newMode === "rich") {
          editor?.commands.setContent(html, false);
          onChange(html);
          richHtmlSnapshotRef.current = html;
        } else {
          const pretty = prettyPrintHtml(html);
          derivedPrettyHtmlRef.current = pretty;
          setRawValue(pretty);
        }
        derivedPlainRef.current = null;
      }

      setMode(newMode);
    };

    // Handle textarea changes
    const handleRawChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      const val = e.target.value;
      setRawValue(val);
      if (mode === "html") {
        onChange(val);
      } else {
        onChange(textToHtml(val));
      }
    };

    const closeLinkPopover = () => {
      setLinkOpen(false);
      setLinkAnchorRect(null);
    };

    const openLinkPopover = () => {
      if (!editor) return;
      const { from, to, empty } = editor.state.selection;
      const selected = empty
        ? ""
        : editor.state.doc.textBetween(from, to, " ");
      const previousUrl = editor.getAttributes("link").href || "";
      const needsText = empty && !editor.isActive("link");
      setLinkNeedsText(needsText);
      setLinkText(selected);
      setLinkUrl(previousUrl);
      // Toolbar open — anchor to the link icon, not the document.
      setLinkAnchorRect(null);
      setLinkOpen(true);
    };

    const applyLink = () => {
      if (!editor) return;
      const href = normalizeLinkUrl(linkUrl);
      if (!href) {
        if (editor.isActive("link")) {
          editor.chain().focus().extendMarkRange("link").unsetLink().run();
        }
        closeLinkPopover();
        return;
      }

      if (linkNeedsText) {
        const label = (linkText || "").trim() || href;
        editor
          .chain()
          .focus()
          .insertContent({
            type: "text",
            text: label,
            marks: [{ type: "link", attrs: { href, target: null } }],
          })
          .run();
      } else {
        editor
          .chain()
          .focus()
          .extendMarkRange("link")
          .setLink({ href, target: null })
          .run();
      }
      closeLinkPopover();
    };

    const removeLink = () => {
      editor?.chain().focus().extendMarkRange("link").unsetLink().run();
      closeLinkPopover();
    };

    useEffect(() => {
      if (!linkOpen) return;
      const t = setTimeout(() => {
        if (linkNeedsText) linkTextRef.current?.focus?.();
        else linkUrlRef.current?.focus?.();
      }, 0);
      return () => clearTimeout(t);
    }, [linkOpen, linkNeedsText]);

    return (
      <div className={cn("border rounded-lg overflow-hidden bg-white", className)}>
        {/* Mode switcher — segmented control */}
        <div className="flex items-center justify-between gap-2 px-2 py-2 border-b bg-muted/40">
          <div className="inline-flex items-center gap-0.5 rounded-md bg-background border p-0.5">
            {MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => handleModeSwitch(m.value)}
                title={m.label}
                className={cn(
                  "inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded transition-colors",
                  mode === m.value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground hover:bg-muted",
                )}
              >
                {m.icon}
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            ))}
          </div>

          {mode === "rich" && (
            <div className="flex items-center gap-0.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => editor?.chain().focus().undo().run()}
                disabled={!editor?.can().undo()}
                className="h-8 w-8 p-0"
                title="Undo"
              >
                <Undo className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => editor?.chain().focus().redo().run()}
                disabled={!editor?.can().redo()}
                className="h-8 w-8 p-0"
                title="Redo"
              >
                <Redo className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        {/* Rich-text formatting toolbar */}
        {mode === "rich" && (
          <div className="flex flex-wrap items-center gap-0.5 px-2 py-1.5 border-b bg-background">
            <Toggle
              size="sm"
              pressed={editor?.isActive("bold") ?? false}
              onPressedChange={() => editor?.chain().focus().toggleBold().run()}
              aria-label="Bold"
            >
              <Bold className="h-4 w-4" />
            </Toggle>
            <Toggle
              size="sm"
              pressed={editor?.isActive("italic") ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleItalic().run()
              }
              aria-label="Italic"
            >
              <Italic className="h-4 w-4" />
            </Toggle>
            <Toggle
              size="sm"
              pressed={editor?.isActive("strike") ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleStrike().run()
              }
              aria-label="Strikethrough"
            >
              <span className="line-through font-bold text-sm">S</span>
            </Toggle>

            <Separator orientation="vertical" className="h-6 mx-1" />

            <Toggle
              size="sm"
              pressed={editor?.isActive("heading", { level: 1 }) ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleHeading({ level: 1 }).run()
              }
              aria-label="Heading 1"
            >
              <Heading1 className="h-4 w-4" />
            </Toggle>
            <Toggle
              size="sm"
              pressed={editor?.isActive("heading", { level: 2 }) ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleHeading({ level: 2 }).run()
              }
              aria-label="Heading 2"
            >
              <Heading2 className="h-4 w-4" />
            </Toggle>
            <Toggle
              size="sm"
              pressed={editor?.isActive("heading", { level: 3 }) ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleHeading({ level: 3 }).run()
              }
              aria-label="Heading 3"
            >
              <Heading3 className="h-4 w-4" />
            </Toggle>

            <Separator orientation="vertical" className="h-6 mx-1" />

            <Toggle
              size="sm"
              pressed={editor?.isActive("bulletList") ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleBulletList().run()
              }
              aria-label="Bullet List"
            >
              <List className="h-4 w-4" />
            </Toggle>
            <Toggle
              size="sm"
              pressed={editor?.isActive("orderedList") ?? false}
              onPressedChange={() =>
                editor?.chain().focus().toggleOrderedList().run()
              }
              aria-label="Ordered List"
            >
              <ListOrdered className="h-4 w-4" />
            </Toggle>

            <Separator orientation="vertical" className="h-6 mx-1" />

            <Popover
              open={linkOpen}
              onOpenChange={(open) => {
                setLinkOpen(open);
                if (!open) setLinkAnchorRect(null);
              }}
            >
              {linkAnchorRect ? (
                <PopoverAnchor asChild>
                  <span
                    aria-hidden
                    className="pointer-events-none fixed z-[60]"
                    style={{
                      top: linkAnchorRect.top,
                      left: linkAnchorRect.left,
                      width: linkAnchorRect.width,
                      height: linkAnchorRect.height,
                    }}
                  />
                </PopoverAnchor>
              ) : null}
              <PopoverTrigger asChild>
                <Toggle
                  size="sm"
                  pressed={(editor?.isActive("link") || linkOpen) ?? false}
                  onPressedChange={(pressed) => {
                    if (pressed) openLinkPopover();
                    else closeLinkPopover();
                  }}
                  aria-label="Link"
                >
                  <LinkIcon className="h-4 w-4" />
                </Toggle>
              </PopoverTrigger>
              <PopoverContent
                align="start"
                side="bottom"
                sideOffset={6}
                className="w-auto max-w-[min(100vw-2rem,360px)] p-2"
                onOpenAutoFocus={(e) => e.preventDefault()}
              >
                <div className="flex items-stretch gap-2">
                  <div className="min-w-[220px] space-y-1.5">
                    {linkNeedsText ? (
                      <div className="relative">
                        <Type className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                        <Input
                          ref={linkTextRef}
                          value={linkText}
                          onChange={(e) => setLinkText(e.target.value)}
                          placeholder="Text"
                          className="h-9 pl-8"
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              linkUrlRef.current?.focus?.();
                            }
                          }}
                        />
                      </div>
                    ) : null}
                    <div className="relative">
                      <LinkIcon className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        ref={linkUrlRef}
                        value={linkUrl}
                        onChange={(e) => setLinkUrl(e.target.value)}
                        placeholder="URL or {variable}"
                        className="h-9 pl-8"
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            applyLink();
                          }
                          if (e.key === "Escape") {
                            e.preventDefault();
                            closeLinkPopover();
                          }
                        }}
                      />
                    </div>
                    {linkUrl ? (
                      <p className="px-0.5 text-[11px] text-muted-foreground break-all">
                        Mapped to:{" "}
                        <span className="font-medium text-foreground">
                          {linkUrl}
                        </span>
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-col justify-center gap-1">
                    <Button
                      type="button"
                      size="sm"
                      className="h-9"
                      disabled={!linkUrl.trim()}
                      onClick={applyLink}
                    >
                      Apply
                    </Button>
                    {editor?.isActive("link") || linkUrl ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-8 text-xs"
                        onClick={removeLink}
                      >
                        Remove
                      </Button>
                    ) : null}
                  </div>
                </div>
              </PopoverContent>
            </Popover>
            <Toggle
              size="sm"
              pressed={editor?.isActive("code") ?? false}
              onPressedChange={() => editor?.chain().focus().toggleCode().run()}
              aria-label="Code"
            >
              <Code className="h-4 w-4" />
            </Toggle>
          </div>
        )}

        {/* Editor Content */}
        {mode === "rich" && (
          <div
            ref={editorContainerRef}
            className={cn(
              "relative",
              editor ? "" : "animate-pulse bg-muted min-h-[300px]",
            )}
            onClickCapture={(event) => {
              const anchor = event.target?.closest?.("a");
              if (!anchor || !editorContainerRef.current?.contains(anchor)) {
                return;
              }
              // Block browser navigation; let TipTap open the link popover.
              event.preventDefault();
            }}
            onAuxClickCapture={(event) => {
              const anchor = event.target?.closest?.("a");
              if (!anchor || !editorContainerRef.current?.contains(anchor)) {
                return;
              }
              event.preventDefault();
            }}
          >
            <EditorContent editor={editor} />
            {suggestOpen && filteredSuggestions.length > 0 ? (
              <div
                className="absolute z-30 min-w-[230px] max-w-[320px] rounded-md border bg-popover p-1 shadow-md"
                style={{
                  left: suggestPosition.left,
                  top: suggestPosition.top,
                }}
              >
                {filteredSuggestions.map((item, idx) => (
                  <button
                    key={item.key}
                    type="button"
                    className={cn(
                      "w-full rounded-sm px-2 py-1.5 text-left",
                      idx === suggestIndex
                        ? "bg-accent text-accent-foreground"
                        : "hover:bg-muted",
                    )}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertVariableFromSuggestion(item.key);
                    }}
                  >
                    <div className="text-xs font-medium">{`{${item.key}}`}</div>
                    <div className="text-[11px] text-muted-foreground line-clamp-1">
                      {item.description || item.label}
                    </div>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        )}

        {mode === "html" && (
          <div className="relative">
            <textarea
              value={rawValue}
              onChange={handleRawChange}
              spellCheck={false}
              className="w-full min-h-[300px] p-4 font-mono text-sm resize-y focus:outline-none bg-[#1e1e2e] text-[#cdd6f4] leading-relaxed"
              placeholder="<!-- Write your HTML here -->"
            />
            <div className="absolute top-2 right-3 text-[10px] text-[#6c7086] pointer-events-none select-none font-mono">
              HTML
            </div>
          </div>
        )}

        {mode === "text" && (
          <textarea
            value={rawValue}
            onChange={handleRawChange}
            className="w-full min-h-[300px] p-4 text-sm resize-y focus:outline-none"
            placeholder="Write plain text email content here..."
          />
        )}

        {showUnsubscribePreview ? (
          <div className="border-t bg-muted/30 px-4 py-3">
            <p className="text-[11px] font-medium text-muted-foreground">
              Added automatically when sending
            </p>
            {sendTimePreview ? <div className="mt-2">{sendTimePreview}</div> : null}
            <div className="mt-2 border-t border-border pt-3 text-center text-xs text-muted-foreground">
              <span className="underline">Unsubscribe</span> from these emails.
            </div>
          </div>
        ) : null}
      </div>
    );
  },
);

TemplateEditor.displayName = "TemplateEditor";

export default TemplateEditor;
