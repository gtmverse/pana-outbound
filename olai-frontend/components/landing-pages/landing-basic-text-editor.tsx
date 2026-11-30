import { useEffect, useRef, type ReactNode } from "react";
import { Extension } from "@tiptap/core";
import { useEditor, EditorContent } from "@tiptap/react";
import { StarterKit } from "@tiptap/starter-kit";
import { Placeholder } from "@tiptap/extension-placeholder";
import { Bold, Italic, Link2, Strikethrough, Underline } from "lucide-react";

import { cn } from "@/lib/utils";
import { serializeLandingCopy, toEditorHtml } from "./landing-rich-text";

const EnterAsLineBreak = Extension.create({
  name: "enterAsLineBreak",
  addKeyboardShortcuts() {
    return {
      Enter: () => this.editor.commands.setHardBreak(),
    };
  },
});

function ToolbarButton({
  label,
  pressed,
  onClick,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 w-7 items-center justify-center rounded text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800",
        pressed && "bg-zinc-200 text-zinc-900",
      )}
    >
      {children}
    </button>
  );
}

export function BasicTextEditor({
  value,
  onChange,
  placeholder = "Description",
  minRows = 2,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  minRows?: number;
}) {
  const valueRef = useRef(value);
  valueRef.current = value;
  const hydrated = useRef(false);

  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    extensions: [
      StarterKit.configure({
        heading: false,
        bulletList: false,
        orderedList: false,
        listItem: false,
        codeBlock: false,
        code: false,
        blockquote: false,
        horizontalRule: false,
        link: {
          openOnClick: false,
          autolink: true,
          linkOnPaste: true,
          HTMLAttributes: {
            rel: "noopener noreferrer nofollow",
            target: "_blank",
          },
        },
      }),
      EnterAsLineBreak,
      Placeholder.configure({
        placeholder,
        showOnlyCurrent: false,
      }),
    ],
    content: toEditorHtml(value),
    editorProps: {
      attributes: {
        class: "px-2.5 py-2 text-sm leading-relaxed text-zinc-800 outline-none",
      },
    },
    onUpdate: ({ editor: current }) => {
      if (!hydrated.current) return;
      const next = serializeLandingCopy(current.getHTML());
      if (next !== valueRef.current) onChange(next);
    },
  });

  useEffect(() => {
    if (!editor) return;
    if (serializeLandingCopy(editor.getHTML()) !== value) {
      editor.commands.setContent(toEditorHtml(value), { emitUpdate: false });
    }
    hydrated.current = true;
  }, [editor, value]);

  return (
    <div className="overflow-hidden rounded-md border border-zinc-200 bg-white focus-within:border-zinc-400">
      <style>{`
        .landing-basic-editor p.is-editor-empty:first-child::before {
          color: #a1a1aa;
          content: attr(data-placeholder);
          float: left;
          height: 0;
          pointer-events: none;
        }
      `}</style>
      <div className="flex items-center gap-0.5 border-b border-zinc-100 px-1 py-0.5">
        <ToolbarButton
          label="Bold"
          pressed={editor?.isActive("bold")}
          onClick={() => editor?.chain().focus().toggleBold().run()}
        >
          <Bold className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Italic"
          pressed={editor?.isActive("italic")}
          onClick={() => editor?.chain().focus().toggleItalic().run()}
        >
          <Italic className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Underline"
          pressed={editor?.isActive("underline")}
          onClick={() => editor?.chain().focus().toggleUnderline().run()}
        >
          <Underline className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Strikethrough"
          pressed={editor?.isActive("strike")}
          onClick={() => editor?.chain().focus().toggleStrike().run()}
        >
          <Strikethrough className="h-3.5 w-3.5" />
        </ToolbarButton>
        <ToolbarButton
          label="Link"
          pressed={editor?.isActive("link")}
          onClick={() => {
            if (!editor) return;
            const previous = String(editor.getAttributes("link").href || "https://");
            const url = window.prompt("Link URL", previous);
            if (url == null) return;
            const next = url.trim();
            if (!next) {
              editor.chain().focus().extendMarkRange("link").unsetLink().run();
              return;
            }
            editor.chain().focus().extendMarkRange("link").setLink({ href: next }).run();
          }}
        >
          <Link2 className="h-3.5 w-3.5" />
        </ToolbarButton>
      </div>
      <div className="landing-basic-editor" style={{ minHeight: `${Math.max(minRows, 2) * 1.35}rem` }}>
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
