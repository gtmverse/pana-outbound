import { HiOutlineChevronDown, HiOutlinePlus, HiOutlineXMark } from "react-icons/hi2";
import useSWR from "swr";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

export interface LeadTag {
  tag_id: string;
  title: string;
  color: string;
}

interface TagsRecordSelectProps {
  workspaceId: string;
  tags: LeadTag[];
  canEdit?: boolean;
  onSave: (tags: LeadTag[]) => Promise<void>;
}

function normalizeTags(raw: unknown): LeadTag[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((tag) => {
      if (typeof tag === "string") {
        return { tag_id: tag, title: tag, color: "#6b7280" };
      }
      if (tag && typeof tag === "object") {
        const t = tag as Record<string, unknown>;
        const tagId = String(t.tag_id ?? t.id ?? "");
        if (!tagId) return null;
        return {
          tag_id: tagId,
          title: String(t.title ?? t.name ?? tagId),
          color: String(t.color ?? "#6b7280"),
        };
      }
      return null;
    })
    .filter(Boolean) as LeadTag[];
}

export default function TagsRecordSelect({
  workspaceId,
  tags: tagsProp,
  canEdit = false,
  onSave,
}: TagsRecordSelectProps) {
  const tags = normalizeTags(tagsProp);

  const { data: tagsData, isLoading } = useSWR(
    workspaceId && canEdit ? `tags-record-${workspaceId}` : null,
    () => apiClient.getTags(workspaceId),
  );

  const availableTags = Array.isArray(tagsData)
    ? tagsData
    : tagsData?.results || [];

  const addTag = (tagId: string) => {
    const selected = availableTags.find(
      (t: LeadTag) => String(t.tag_id) === String(tagId),
    );
    if (!selected || tags.some((t) => String(t.tag_id) === String(tagId))) {
      return;
    }
    void onSave([...tags, selected]);
  };

  const removeTag = (tagId: string) => {
    void onSave(tags.filter((t) => String(t.tag_id) !== String(tagId)));
  };

  return (
    <div
      className={cn(
        "flex min-w-0 flex-wrap items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors",
        canEdit && "hover:border-gray-200 hover:bg-gray-50",
      )}
    >
      {tags.length > 0 ? (
        tags.map((tag) => (
          <span
            key={tag.tag_id}
            className="inline-flex max-w-full items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-medium"
            style={{
              backgroundColor: `${tag.color}20`,
              color: tag.color,
              border: `1px solid ${tag.color}`,
            }}
          >
            <span className="truncate">{tag.title}</span>
            {canEdit ? (
              <button
                type="button"
                onClick={() => removeTag(String(tag.tag_id))}
                className="shrink-0 rounded-full hover:opacity-70"
                aria-label={`Remove ${tag.title}`}
              >
                <HiOutlineXMark className="h-3 w-3" />
              </button>
            ) : null}
          </span>
        ))
      ) : (
        <span className="text-sm italic text-gray-400">No tags</span>
      )}

      {canEdit ? (
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-0.5 rounded-md px-1 py-0.5 text-xs text-gray-500 hover:bg-gray-100 hover:text-gray-800"
              disabled={isLoading}
              aria-label="Add tag"
            >
              <HiOutlinePlus className="h-3.5 w-3.5" />
              <HiOutlineChevronDown className="h-3 w-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="max-h-56 w-48 overflow-y-auto">
            {availableTags
              .filter(
                (tag: LeadTag) =>
                  !tags.some((t) => String(t.tag_id) === String(tag.tag_id)),
              )
              .map((tag: LeadTag) => (
                <DropdownMenuItem
                  key={tag.tag_id}
                  className="flex cursor-pointer items-center gap-2"
                  onClick={() => addTag(String(tag.tag_id))}
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="truncate text-sm">{tag.title}</span>
                </DropdownMenuItem>
              ))}
            {!isLoading &&
            availableTags.filter(
              (tag: LeadTag) =>
                !tags.some((t) => String(t.tag_id) === String(tag.tag_id)),
            ).length === 0 ? (
              <div className="px-2 py-3 text-xs text-gray-500">
                No more tags available
              </div>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
