import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { format, formatDistanceToNow, isToday, isYesterday } from "date-fns";
import {
  HiOutlinePaperAirplane,
  HiOutlinePaperClip,
  HiOutlinePencilSquare,
  HiOutlineTrash,
  HiOutlineXMark,
} from "react-icons/hi2";
import { FileText, Image as ImageIcon } from "lucide-react";
import { toast } from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import { resolveUploadMimeType } from "@/lib/uploadMimeType";
import NoteAttachmentPreviewDialog from "@/components/notes/NoteAttachmentPreviewDialog";

export type NoteAttachment = {
  id: string;
  file_name: string;
  file_size?: number;
  type?: string;
  mime_type?: string | null;
  url?: string;
};

export type NoteMentionUser = {
  id: string;
  name?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

export type ChatNote = {
  id: string;
  body: string;
  mentioned_user_ids?: string[];
  mentioned_users?: NoteMentionUser[];
  attachments?: NoteAttachment[];
  created_by_id?: string | null;
  created_by_name?: string | null;
  created_by_email?: string | null;
  created_by_avatar_url?: string | null;
  created_at: string;
  updated_at?: string;
};

type WorkspaceMember = {
  user?: string;
  user_id?: string;
  user_name?: string;
  user_email?: string;
  user_avatar_url?: string;
};

type MentionCandidate = {
  id: string;
  name: string;
  email: string;
  avatar_url?: string | null;
};

interface ChatNotesPanelProps {
  workspaceId: string;
  notesUrl: string;
  noteDeleteUrl: (noteId: string) => string;
  attachmentModule:
    | "lead_note"
    | "event_note"
    | "demo_booking_note"
    | "expense_note"
    | "budget_note";
  canEdit?: boolean;
  className?: string;
  listClassName?: string;
  emptyHint?: string;
}

function formatNoteTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  if (isToday(date)) {
    return formatDistanceToNow(date, { addSuffix: true });
  }
  if (isYesterday(date)) {
    return `Yesterday · ${format(date, "h:mm a")}`;
  }
  return format(date, "MMM d, yyyy · h:mm a");
}

function notesListFromResponse(data: unknown): ChatNote[] {
  if (Array.isArray(data)) return data as ChatNote[];
  if (data && typeof data === "object") {
    const results = (data as { results?: unknown }).results;
    if (Array.isArray(results)) return results as ChatNote[];
  }
  return [];
}

function formatSize(bytes?: number) {
  if (!bytes) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function renderNoteBody(body: string, mentions: NoteMentionUser[] = []) {
  const text = body || "";
  if (!text) {
    return <span className="italic text-gray-400">Shared an attachment</span>;
  }
  const names = mentions
    .map((m) => (m.name || m.email || "").trim())
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  if (!names.length) {
    return text;
  }
  const pattern = new RegExp(
    `@(?:${names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`,
    "g",
  );
  const parts: Array<string | { mention: string }> = [];
  let last = 0;
  for (const match of text.matchAll(pattern)) {
    const idx = match.index ?? 0;
    if (idx > last) parts.push(text.slice(last, idx));
    parts.push({ mention: match[0] });
    last = idx + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.map((part, i) =>
    typeof part === "string" ? (
      <span key={i}>{part}</span>
    ) : (
      <span
        key={i}
        className="rounded-md bg-violet-50 px-1 py-0.5 font-medium text-violet-700"
      >
        {part.mention}
      </span>
    ),
  );
}

async function uploadNoteAttachment(options: {
  workspaceId: string;
  module: string;
  noteId: string;
  file: File;
}): Promise<NoteAttachment> {
  const { workspaceId, module, noteId, file } = options;
  const mimeType = resolveUploadMimeType(file);
  const presigned = (await apiClient.post(
    `/v1/${workspaceId}/attachments/presigned-url/`,
    {
      workspaceId,
      fileName: file.name,
      fileType: mimeType,
      groupId: module,
    },
  )) as { url: string; s3Key: string; publicUrl?: string };

  const s3Res = await fetch(presigned.url, {
    method: "PUT",
    headers: { "Content-Type": mimeType },
    body: file,
  });
  if (!s3Res.ok) throw new Error("Upload failed");

  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  const imgExts = ["jpg", "jpeg", "png", "gif", "svg", "webp", "jfif"];
  const docExts = ["pdf", "doc", "docx", "txt"];
  const sheetExts = ["xls", "xlsx", "csv"];
  const broadType = imgExts.includes(ext)
    ? "image"
    : docExts.includes(ext)
      ? "document"
      : sheetExts.includes(ext)
        ? "sheet"
        : "other";

  const formData = new FormData();
  formData.append("module", module);
  formData.append("module_id", noteId);
  formData.append("file_name", file.name);
  formData.append("file_size", String(file.size));
  formData.append("mime_type", mimeType);
  formData.append("s3_key", presigned.s3Key);
  formData.append("type", broadType);
  formData.append("extension_type", ext);
  if (presigned.publicUrl) {
    formData.append("preview_url", presigned.publicUrl);
  }

  return (await apiClient.post(
    `/v1/${workspaceId}/attachments/`,
    formData,
  )) as NoteAttachment;
}

export default function ChatNotesPanel({
  workspaceId,
  notesUrl,
  noteDeleteUrl,
  attachmentModule,
  canEdit = false,
  className,
  listClassName,
  emptyHint = "Add the first note below.",
}: ChatNotesPanelProps) {
  const { data, error, isLoading, mutate } = useSWR(
    notesUrl,
    (url) => apiClient.get(url),
  );
  const notes = notesListFromResponse(data);
  const { data: membersRaw } = useSWR(
    workspaceId && canEdit ? `workspace-members-notes-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );
  const members: MentionCandidate[] = useMemo(() => {
    const list: WorkspaceMember[] = Array.isArray(membersRaw)
      ? membersRaw
      : membersRaw?.results || membersRaw?.data || [];
    return list
      .map((m) => {
        const id = String(m.user || m.user_id || "");
        if (!id) return null;
        return {
          id,
          name: m.user_name || m.user_email || "Unknown",
          email: m.user_email || "",
          avatar_url: m.user_avatar_url || null,
        };
      })
      .filter(Boolean) as MentionCandidate[];
  }, [membersRaw]);

  const [draft, setDraft] = useState("");
  const [mentionedIds, setMentionedIds] = useState<string[]>([]);
  const [pendingFiles, setPendingFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [previewAttachment, setPreviewAttachment] =
    useState<NoteAttachment | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editTextareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!listRef.current) return;
    listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [notes.length]);

  const filteredMentions = useMemo(() => {
    const q = mentionQuery.trim().toLowerCase();
    if (!q) return members.slice(0, 8);
    return members
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [members, mentionQuery]);

  const detectMention = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const match = before.match(/(^|\s)@([^\s@]*)$/);
    if (!match) {
      setMentionOpen(false);
      setMentionQuery("");
      return;
    }
    setMentionOpen(true);
    setMentionQuery(match[2] || "");
    setMentionIndex(0);
  };

  const insertMention = (member: MentionCandidate) => {
    const el = textareaRef.current;
    if (!el) return;
    const caret = el.selectionStart ?? draft.length;
    const before = draft.slice(0, caret);
    const after = draft.slice(caret);
    const replaced = before.replace(/(^|\s)@([^\s@]*)$/, `$1@${member.name} `);
    setDraft(replaced + after);
    setMentionedIds((prev) =>
      prev.includes(member.id) ? prev : [...prev, member.id],
    );
    setMentionOpen(false);
    setMentionQuery("");
    requestAnimationFrame(() => {
      el.focus();
      const pos = replaced.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const sendNote = async () => {
    const body = draft.trim();
    if ((!body && pendingFiles.length === 0) || !notesUrl || sending || !canEdit)
      return;
    try {
      setSending(true);
      const created = await apiClient.post(notesUrl, {
        body,
        mentioned_user_ids: mentionedIds,
        has_attachments: pendingFiles.length > 0,
      });
      let note = (created || {}) as ChatNote;
      if (note?.id && pendingFiles.length > 0) {
        const uploaded: NoteAttachment[] = [];
        for (const file of pendingFiles) {
          try {
            const att = await uploadNoteAttachment({
              workspaceId,
              module: attachmentModule,
              noteId: note.id,
              file,
            });
            uploaded.push(att);
          } catch {
            toast.error(`Failed to upload ${file.name}`);
          }
        }
        note = { ...note, attachments: uploaded };
      }
      await mutate(
        (prev: unknown) => {
          const list = notesListFromResponse(prev);
          return note?.id ? [...list, note] : list;
        },
        { revalidate: true },
      );
      setDraft("");
      setMentionedIds([]);
      setPendingFiles([]);
      textareaRef.current?.focus();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add note");
    } finally {
      setSending(false);
    }
  };

  const deleteNote = async (noteId: string) => {
    if (!canEdit || deletingId || savingEdit) return;
    try {
      setDeletingId(noteId);
      if (editingId === noteId) {
        setEditingId(null);
        setEditDraft("");
      }
      await apiClient.delete(noteDeleteUrl(noteId));
      await mutate(
        (prev: unknown) =>
          notesListFromResponse(prev).filter((n) => n.id !== noteId),
        { revalidate: true },
      );
    } catch (err: any) {
      toast.error(err?.message || "Failed to delete note");
    } finally {
      setDeletingId(null);
    }
  };

  const startEditNote = (note: ChatNote) => {
    if (!canEdit || savingEdit) return;
    setEditingId(note.id);
    setEditDraft(note.body || "");
    requestAnimationFrame(() => {
      editTextareaRef.current?.focus();
      const len = (note.body || "").length;
      editTextareaRef.current?.setSelectionRange(len, len);
    });
  };

  const cancelEditNote = () => {
    if (savingEdit) return;
    setEditingId(null);
    setEditDraft("");
  };

  const saveEditNote = async () => {
    if (!canEdit || !editingId || savingEdit) return;
    const text = editDraft.trim();
    if (!text) {
      toast.error("Note cannot be empty");
      return;
    }
    try {
      setSavingEdit(true);
      const updated = await apiClient.patch(noteDeleteUrl(editingId), {
        body: text,
      });
      await mutate(
        (prev: unknown) =>
          notesListFromResponse(prev).map((n) =>
            n.id === editingId
              ? {
                  ...n,
                  body: updated?.body ?? text,
                  updated_at: updated?.updated_at || n.updated_at,
                }
              : n,
          ),
        { revalidate: true },
      );
      setEditingId(null);
      setEditDraft("");
      toast.success("Note updated");
    } catch (err: any) {
      toast.error(err?.message || "Failed to update note");
    } finally {
      setSavingEdit(false);
    }
  };

  const canSend = Boolean(draft.trim() || pendingFiles.length > 0);

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div
        ref={listRef}
        className={cn(
          "space-y-4 overflow-y-auto pr-0.5",
          listClassName ?? (notes.length > 0 ? "max-h-80" : "max-h-24"),
        )}
      >
        {isLoading ? (
          <p className="text-sm text-gray-500">Loading notes…</p>
        ) : error ? (
          <p className="text-sm text-red-600">Could not load notes.</p>
        ) : notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/70 dark:border-border/80 dark:bg-card/40 px-4 py-6 text-center">
            <p className="text-sm text-gray-500 dark:text-gray-400">No notes yet</p>
            {canEdit ? (
              <p className="mt-1 text-xs text-gray-400 dark:text-gray-500">{emptyHint}</p>
            ) : null}
          </div>
        ) : (
          notes.map((note) => {
            const author =
              note.created_by_name || note.created_by_email || "Unknown";
            const attachments = note.attachments || [];
            const isEditing = editingId === note.id;
            return (
              <div key={note.id} className="group/note flex gap-3">
                <UserAvatar
                  name={note.created_by_name}
                  email={note.created_by_email}
                  src={note.created_by_avatar_url}
                  size="sm"
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-[13px] font-semibold text-gray-900">
                      {author}
                    </span>
                    <span className="shrink-0 text-[11px] text-gray-400">
                      {formatNoteTimestamp(note.created_at)}
                    </span>
                    {canEdit && !isEditing ? (
                      <div className="ml-auto flex items-center gap-0.5 opacity-0 transition-opacity group-hover/note:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          onClick={() => startEditNote(note)}
                          disabled={Boolean(deletingId) || savingEdit}
                          className="rounded-md p-1 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:opacity-40"
                          aria-label="Edit note"
                        >
                          <HiOutlinePencilSquare className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void deleteNote(note.id)}
                          disabled={deletingId === note.id || savingEdit}
                          className="rounded-md p-1 text-gray-600 transition-colors hover:bg-gray-100 hover:text-gray-800 disabled:opacity-40"
                          aria-label="Delete note"
                        >
                          <HiOutlineTrash className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {isEditing ? (
                    <div className="mt-1 rounded-2xl rounded-tl-md border border-violet-200 bg-white px-3 py-2 shadow-sm">
                      <textarea
                        ref={editTextareaRef}
                        value={editDraft}
                        onChange={(e) => setEditDraft(e.target.value)}
                        rows={3}
                        disabled={savingEdit}
                        className="w-full resize-none border-0 bg-transparent p-0 text-sm leading-relaxed text-gray-700 outline-none focus:ring-0"
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            e.preventDefault();
                            cancelEditNote();
                          }
                          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                            e.preventDefault();
                            void saveEditNote();
                          }
                        }}
                      />
                      <div className="mt-2 flex items-center justify-end gap-2 border-t border-gray-100 pt-2">
                        <button
                          type="button"
                          onClick={cancelEditNote}
                          disabled={savingEdit}
                          className="rounded-md px-2.5 py-1 text-xs font-medium text-gray-500 hover:bg-gray-50 hover:text-gray-700 disabled:opacity-40"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => void saveEditNote()}
                          disabled={savingEdit || !editDraft.trim()}
                          className="rounded-md bg-violet-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-violet-700 disabled:opacity-40"
                        >
                          {savingEdit ? "Saving…" : "Save"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-1 rounded-2xl rounded-tl-md bg-gray-50 px-3 py-2">
                      <p className="whitespace-pre-wrap text-sm leading-relaxed text-gray-700">
                        {renderNoteBody(note.body, note.mentioned_users)}
                      </p>
                      {attachments.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5 border-t border-gray-200/70 pt-2">
                          {attachments.map((att) => {
                            const isImage =
                              att.type === "image" ||
                              att.mime_type?.startsWith("image/");
                            return (
                              <button
                                key={att.id}
                                type="button"
                                onClick={() => setPreviewAttachment(att)}
                                className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-2 py-1 text-left text-xs text-gray-700 shadow-sm transition-colors hover:border-gray-300 hover:bg-gray-50"
                              >
                                {isImage ? (
                                  <ImageIcon className="h-3.5 w-3.5 text-sky-500" />
                                ) : (
                                  <FileText className="h-3.5 w-3.5 text-gray-500" />
                                )}
                                <span className="truncate">{att.file_name}</span>
                                {att.file_size ? (
                                  <span className="text-gray-400">
                                    {formatSize(att.file_size)}
                                  </span>
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      ) : null}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {canEdit ? (
        <div className="relative shrink-0">
          {mentionOpen && filteredMentions.length > 0 ? (
            <div className="absolute bottom-[calc(100%+6px)] left-0 z-20 w-72 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-xl shadow-gray-200/60">
              <div className="border-b border-gray-100 px-3 py-2 text-[11px] font-medium uppercase tracking-wide text-gray-400">
                Mention someone
              </div>
              <div className="max-h-52 overflow-y-auto py-1">
                {filteredMentions.map((member, idx) => (
                  <button
                    key={member.id}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      insertMention(member);
                    }}
                    className={cn(
                      "flex w-full items-center gap-2.5 px-3 py-2 text-left transition-colors",
                      idx === mentionIndex
                        ? "bg-gray-900 text-white"
                        : "hover:bg-gray-50",
                    )}
                  >
                    <UserAvatar
                      name={member.name}
                      email={member.email}
                      src={member.avatar_url}
                      size="xs"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      <span
                        className={cn(
                          "block text-sm font-medium",
                          idx === mentionIndex
                            ? "text-white"
                            : "text-gray-900",
                        )}
                      >
                        {member.name}
                      </span>
                      {member.email ? (
                        <span
                          className={cn(
                            "block truncate text-xs",
                            idx === mentionIndex
                              ? "text-white/70"
                              : "text-gray-400",
                          )}
                        >
                          {member.email}
                        </span>
                      ) : null}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          <div
            className={cn(
              "rounded-2xl border bg-white dark:bg-card dark:border-border shadow-xs transition-shadow",
              "border-gray-200 dark:border-border focus-within:border-gray-300 dark:focus-within:border-border focus-within:shadow-md focus-within:ring-2 focus-within:ring-gray-100 dark:focus-within:ring-primary/20",
            )}
          >
            {pendingFiles.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 border-b border-gray-100 dark:border-border px-3 pt-3">
                {pendingFiles.map((file, idx) => (
                  <span
                    key={`${file.name}-${idx}`}
                    className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 dark:bg-muted px-2.5 py-1 text-xs text-gray-700 dark:text-gray-200"
                  >
                    <HiOutlinePaperClip className="h-3 w-3 text-gray-400" />
                    <span className="max-w-[9rem] truncate">{file.name}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPendingFiles((prev) =>
                          prev.filter((_, i) => i !== idx),
                        )
                      }
                      className="rounded-full p-0.5 text-gray-400 hover:bg-gray-200 dark:hover:bg-accent hover:text-gray-700 dark:hover:text-gray-200"
                      aria-label="Remove file"
                    >
                      <HiOutlineXMark className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <textarea
              ref={textareaRef}
              value={draft}
              disabled={sending}
              onChange={(e) => {
                const value = e.target.value;
                setDraft(value);
                detectMention(value, e.target.selectionStart || 0);
              }}
              onKeyDown={(e) => {
                if (mentionOpen && filteredMentions.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setMentionIndex((i) =>
                      i + 1 >= filteredMentions.length ? 0 : i + 1,
                    );
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setMentionIndex((i) =>
                      i - 1 < 0 ? filteredMentions.length - 1 : i - 1,
                    );
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    insertMention(filteredMentions[mentionIndex]);
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setMentionOpen(false);
                    return;
                  }
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendNote();
                }
              }}
              placeholder="Write a note… Use @ to mention"
              rows={2}
              className="min-h-[52px] w-full resize-none border-0 bg-transparent px-3.5 pb-2 pt-3 text-sm leading-relaxed text-gray-900 dark:text-gray-100 outline-none placeholder:text-gray-400 dark:placeholder:text-gray-500 disabled:opacity-60"
            />

            <div className="flex items-center justify-between gap-2 px-2.5 pb-2.5">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={sending}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40"
                  aria-label="Attach file"
                  title="Attach file"
                >
                  <HiOutlinePaperClip className="h-4 w-4" />
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const files = Array.from(e.target.files || []);
                    if (files.length) {
                      setPendingFiles((prev) =>
                        [...prev, ...files].slice(0, 5),
                      );
                    }
                    e.target.value = "";
                  }}
                />
                <span className="hidden text-[11px] text-gray-400 sm:inline">
                  @ mention · Enter to send
                </span>
              </div>
              <button
                type="button"
                onClick={() => void sendNote()}
                disabled={sending || !canSend}
                className={cn(
                  "inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors",
                  canSend
                    ? "bg-gray-900 text-white hover:bg-gray-800"
                    : "bg-gray-100 text-gray-400",
                  "disabled:cursor-not-allowed disabled:opacity-60",
                )}
                aria-label="Add note"
              >
                <HiOutlinePaperAirplane className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <NoteAttachmentPreviewDialog
        open={Boolean(previewAttachment)}
        attachment={previewAttachment}
        onOpenChange={(open) => {
          if (!open) setPreviewAttachment(null);
        }}
      />
    </div>
  );
}
