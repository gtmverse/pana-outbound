// @ts-nocheck
import { useState } from "react";
import { Variable, ChevronDown, Copy, Check } from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface VariableInfo {
  key: string;
  label: string;
  description?: string;
}

interface VariablePickerProps {
  variables: VariableInfo[];
  onSelect: (variable: VariableInfo) => void;
  className?: string;
}

export default function VariablePicker({
  variables,
  onSelect,
  className,
}: VariablePickerProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const filteredVariables = variables.filter(
    (v) =>
      v.key.toLowerCase().includes(search.toLowerCase()) ||
      v.label.toLowerCase().includes(search.toLowerCase())
  );

  const handleSelect = (variable: VariableInfo) => {
    onSelect(variable);
    setCopiedKey(variable.key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleCopy = (variable: VariableInfo) => {
    navigator.clipboard.writeText(`{${variable.key}}`);
    setCopiedKey(variable.key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  return (
    <Popover open={isOpen} onOpenChange={setIsOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn("gap-2", className)}
          type="button"
        >
          <Variable className="h-4 w-4" />
          Insert Variable
          <ChevronDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-80 p-0 flex flex-col"
        style={{ maxHeight: "min(420px, calc(100dvh - 120px))" }}
        align="start"
      >
        {/* Sticky search — never scrolls away */}
        <div className="shrink-0 p-3 border-b">
          <Input
            placeholder="Search variables..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-8"
          />
        </div>

        {/* Scrollable variable list */}
        <div
          className="flex-1 overflow-y-auto min-h-0"
          onWheel={(e) => e.stopPropagation()}
        >
          {filteredVariables.length === 0 ? (
            <div className="p-4 text-center text-sm text-muted-foreground">
              No variables found
            </div>
          ) : (
            <div className="p-1">
              {filteredVariables.map((variable) => (
                <div
                  key={variable.key}
                  className="flex items-center justify-between p-2 hover:bg-muted rounded-md cursor-pointer group"
                  onClick={() => handleSelect(variable)}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <code className="text-sm font-mono text-primary bg-primary/10 px-1.5 py-0.5 rounded">
                        {`{${variable.key}}`}
                      </code>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1 truncate">
                      {variable.description || variable.label}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 opacity-0 group-hover:opacity-100"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleCopy(variable);
                    }}
                  >
                    {copiedKey === variable.key ? (
                      <Check className="h-3 w-3 text-green-600" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sticky footer hint */}
        <div className="shrink-0 p-3 border-t bg-muted/30">
          <p className="text-xs text-muted-foreground">
            Click to insert at cursor position, or copy the variable
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
