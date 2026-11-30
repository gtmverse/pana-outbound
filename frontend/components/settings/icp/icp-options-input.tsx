import { useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  createIcpOption,
  useIcpOptions,
  useRefreshIcpOptions,
  type IcpOptionType,
} from "@/lib/icpOptions";
import { ChipsInput } from "./chips-input";

interface IcpOptionsInputProps {
  workspaceId: string | undefined;
  type: IcpOptionType;
  value: string[];
  onChange: (next: string[]) => void;
  id?: string;
  disabled?: boolean;
  placeholder?: string;
}

const SEARCH_DEBOUNCE_MS = 200;

/**
 * Multi-select backed by the workspace's ICP options for one dropdown `type`.
 * Typing searches the backend; adding a value that isn't listed stores it (or
 * reuses an existing match), so it's offered in every ICP from then on.
 */
export function IcpOptionsInput({
  workspaceId,
  type,
  value,
  onChange,
  id,
  disabled,
  placeholder,
}: IcpOptionsInputProps) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query]);

  const { data, isLoading, isValidating } = useIcpOptions(workspaceId, type, debounced);
  const refresh = useRefreshIcpOptions();
  const options = useMemo(() => (data ?? []).map((o) => o.value), [data]);

  const onCreate = async (typed: string) => {
    if (!workspaceId) return typed;
    try {
      const option = await createIcpOption(workspaceId, type, typed);
      void refresh(workspaceId, type);
      return option.value;
    } catch (err: any) {
      // Domains are validated server-side; surface that instead of adding a bad chip.
      if (type === "domain") {
        toast.error(err?.message || `“${typed}” is not a valid domain.`);
        return null;
      }
      throw err;
    }
  };

  return (
    <ChipsInput
      id={id}
      value={value}
      onChange={onChange}
      options={options}
      disabled={disabled}
      placeholder={placeholder}
      onQueryChange={setQuery}
      onCreate={disabled ? undefined : onCreate}
      loading={isLoading || isValidating || query !== debounced}
    />
  );
}
