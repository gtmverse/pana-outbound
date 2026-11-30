// @ts-nocheck
import React from "react";
import { Button } from "@/components/ui/button";
import {
  Search,
  Filter,
  CheckSquare,
  AlertCircle,
  User,
  Calendar,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuSeparator,
  DropdownMenuLabel,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";

interface TaskFiltersProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  activeFilters: any[];
  addFilter: (
    field: string,
    operator: string,
    value: any,
    label?: string
  ) => void;
  removeFilter: (index: number) => void;
  setActiveFilters: (filters: any[]) => void;
  members: any[];
}

/**
 * TaskFilters Component
 * Handles searching, filtering by status, priority, assignee, and due date.
 * Also renders active filter chips.
 */
const TaskFilters: React.FC<TaskFiltersProps> = ({
  searchQuery,
  setSearchQuery,
  activeFilters,
  addFilter,
  removeFilter,
  setActiveFilters,
  members,
}) => {
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <span className="text-lg font-medium">Event tasks</span>

        <div className="flex items-center gap-2">
          {/* Advanced Filter Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-gray-200 shadow-sm bg-white"
              >
                <Filter className="w-4 h-4 mr-2 text-gray-500" />
                Filter
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="end"
              className="w-56 shadow-xl border-gray-100"
            >
              <DropdownMenuLabel className="text-xs font-bold text-gray-400 uppercase tracking-widest px-3 py-2">
                Filter by
              </DropdownMenuLabel>
              <DropdownMenuSeparator />

              {/* Status Submenu */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="cursor-pointer">
                  <CheckSquare className="w-4 h-4 mr-2 text-gray-400" />
                  Status
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {["OPEN", "IN_PROGRESS", "DONE"].map((val) => (
                        <DropdownMenuItem
                          key={val}
                          onClick={() => addFilter("status", "is", val)}
                          className="cursor-pointer uppercase text-xs font-bold"
                        >
                          {val.replace("_", " ")}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is not
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {["OPEN", "IN_PROGRESS", "DONE"].map((val) => (
                        <DropdownMenuItem
                          key={val}
                          onClick={() => addFilter("status", "is_not", val)}
                          className="cursor-pointer uppercase text-xs font-bold"
                        >
                          {val.replace("_", " ")}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              {/* Priority Submenu */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="cursor-pointer">
                  <AlertCircle className="w-4 h-4 mr-2 text-gray-400" />
                  Priority
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-48">
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((val) => (
                        <DropdownMenuItem
                          key={val}
                          onClick={() => addFilter("priority", "is", val)}
                          className="cursor-pointer uppercase text-xs font-bold"
                        >
                          {val}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is not
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                      {["LOW", "MEDIUM", "HIGH", "CRITICAL"].map((val) => (
                        <DropdownMenuItem
                          key={val}
                          onClick={() => addFilter("priority", "is_not", val)}
                          className="cursor-pointer uppercase text-xs font-bold"
                        >
                          {val}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              {/* Assignee Submenu */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="cursor-pointer">
                  <User className="w-4 h-4 mr-2 text-gray-400" />
                  Assignee
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-56 max-h-80 overflow-y-auto">
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-56">
                      {members?.map((m: any) => (
                        <DropdownMenuItem
                          key={m.user}
                          onClick={() =>
                            addFilter(
                              "assignee",
                              "is",
                              m.user,
                              m.user_name || m.user_email
                            )
                          }
                          className="cursor-pointer"
                        >
                          {m.user_name || m.user_email}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                  <DropdownMenuSub>
                    <DropdownMenuSubTrigger className="cursor-pointer">
                      is not
                    </DropdownMenuSubTrigger>
                    <DropdownMenuSubContent className="w-56">
                      {members?.map((m: any) => (
                        <DropdownMenuItem
                          key={m.user}
                          onClick={() =>
                            addFilter(
                              "assignee",
                              "is_not",
                              m.user,
                              m.user_name || m.user_email
                            )
                          }
                          className="cursor-pointer"
                        >
                          {m.user_name || m.user_email}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuSub>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              {/* Date Filter */}
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className="cursor-pointer">
                  <Calendar className="w-4 h-4 mr-2 text-gray-400" />
                  Due Date
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="p-2">
                  <input
                    type="date"
                    onChange={(e) => {
                      if (e.target.value)
                        addFilter(
                          "due_date",
                          "is",
                          e.target.value,
                          e.target.value
                        );
                    }}
                    className="w-full px-2 py-1 border rounded text-xs"
                  />
                  <p className="text-[10px] text-gray-400 mt-2 px-1 italic">
                    Shows tasks due on or before date
                  </p>
                </DropdownMenuSubContent>
              </DropdownMenuSub>

              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => {
                  setActiveFilters([]);
                  setSearchQuery("");
                }}
                className="text-red-600 font-bold uppercase text-[10px] tracking-widest cursor-pointer px-3 py-2"
              >
                Clear all filters
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Search Input */}
          <div className="flex relative items-center max-w-lg gap-2">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search title..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent bg-white shadow-sm"
            />
          </div>
        </div>
      </div>

      {/* Filter Chips rendering */}
      {activeFilters.length > 0 && (
        <div className="flex flex-wrap gap-2 items-center">
          <span className="text-[10px] font-bold text-gray-400 uppercase tracking-widest mr-1">
            Active filters:
          </span>
          {activeFilters.map((filter, index) => (
            <Badge
              key={`${filter.field}-${index}`}
              variant="secondary"
              className="bg-primary/10 text-primary border-primary/20 hover:bg-primary/20 pr-1 gap-1 flex items-center py-1 px-3 rounded-lg"
            >
              <span className="font-bold opacity-70 uppercase text-[10px]">
                {filter.field}
              </span>
              <span className="text-[10px] font-medium opacity-50">
                {filter.operator.replace("_", " ")}
              </span>
              <span className="font-bold text-xs">
                {filter.valueLabel || filter.value}
              </span>
              <button
                onClick={() => removeFilter(index)}
                className="hover:bg-primary/10 p-0.5 rounded-full"
              >
                <X className="w-3 h-3" />
              </button>
            </Badge>
          ))}
          <button
            onClick={() => setActiveFilters([])}
            className="text-[10px] font-bold text-gray-400 hover:text-gray-600 underline decoration-gray-300 underline-offset-4"
          >
            Clear all
          </button>
        </div>
      )}
    </div>
  );
};

export default TaskFilters;
