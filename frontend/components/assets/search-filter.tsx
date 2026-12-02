// @ts-nocheck
import { Button } from "@/components/ui/button";
import {
  Search,
  SortDesc,
  ArrowDownAZ,
  ArrowUpAZ,
  Calendar,
  HardDrive,
  Filter,
  X,
  Image,
  FileText,
  File,
  Sheet,
  Video,
  Music,
  Archive,
  RotateCcw,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
  DropdownMenuCheckboxItem,
} from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";

export type SortOption =
  | "name_asc"
  | "name_desc"
  | "date_desc"
  | "date_asc"
  | "size_desc"
  | "size_asc";

export type FilterOption =
  | "images"
  | "documents"
  | "pdf"
  | "spreadsheets"
  | "videos"
  | "audio"
  | "archives"
  | "other";

interface SearchAndFilterProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  currentSort: SortOption;
  onSortChange: (sort: SortOption) => void;
  activeFilters: string[];
  onFilterChange: (filters: string[]) => void;
}

const filterOptions: { value: FilterOption; label: string; icon: any }[] = [
  { value: "images", label: "Images", icon: Image },
  { value: "documents", label: "Documents", icon: FileText },
  { value: "pdf", label: "PDF Files", icon: File },
  { value: "spreadsheets", label: "Spreadsheets", icon: Sheet },
  { value: "videos", label: "Videos", icon: Video },
  { value: "audio", label: "Audio", icon: Music },
  { value: "archives", label: "Archives", icon: Archive },
  { value: "other", label: "Other", icon: File },
];

export function SearchAndFilter({
  searchQuery,
  setSearchQuery,
  currentSort,
  onSortChange,
  activeFilters,
  onFilterChange,
}: SearchAndFilterProps) {
  const getSortLabel = (sort: SortOption) => {
    switch (sort) {
      case "name_asc":
        return "Name (A-Z)";
      case "name_desc":
        return "Name (Z-A)";
      case "date_desc":
        return "Newest First";
      case "date_asc":
        return "Oldest First";
      case "size_desc":
        return "Size (Largest)";
      case "size_asc":
        return "Size (Smallest)";
      default:
        return "Sort by";
    }
  };

  const toggleFilter = (filter: string) => {
    if (activeFilters.includes(filter)) {
      onFilterChange(activeFilters.filter((f) => f !== filter));
    } else {
      onFilterChange([...activeFilters, filter]);
    }
  };

  const clearAllFilters = () => {
    onFilterChange([]);
    setSearchQuery("");
    onSortChange("date_desc");
  };

  const hasActiveFilters = activeFilters.length > 0 || searchQuery !== "";

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-lg font-medium text-gray-600">All Assets</span>
        <div className="flex items-center gap-2">
          {/* Reset Button */}
          {hasActiveFilters && (
            <Button
              variant="ghost"
              size="sm"
              onClick={clearAllFilters}
              className="text-gray-600 hover:text-gray-900"
            >
              <RotateCcw className="w-4 h-4 mr-1" />
              Reset
            </Button>
          )}

          {/* Filter Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-gray-200 min-w-[120px] justify-between relative"
              >
                <span className="flex items-center text-xs">
                  <Filter className="w-3.5 h-3.5 mr-2 text-gray-400" />
                  Filter
                  {activeFilters.length > 0 && (
                    <Badge
                      variant="secondary"
                      className="ml-2 bg-primary/15 text-primary text-xs px-1.5 py-0"
                    >
                      {activeFilters.length}
                    </Badge>
                  )}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <div className="px-2 py-1.5 text-xs font-semibold text-gray-500">
                FILE TYPES
              </div>
              {filterOptions.map((option) => {
                const Icon = option.icon;
                return (
                  <DropdownMenuCheckboxItem
                    key={option.value}
                    checked={activeFilters.includes(option.value)}
                    onCheckedChange={() => toggleFilter(option.value)}
                  >
                    <Icon className="w-4 h-4 mr-2 text-gray-500" />
                    {option.label}
                  </DropdownMenuCheckboxItem>
                );
              })}
              {activeFilters.length > 0 && (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => onFilterChange([])}
                    className="text-primary"
                  >
                    <X className="w-4 h-4 mr-2" />
                    Clear Filters
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Sort Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="border-gray-200 min-w-[140px] justify-between"
              >
                <span className="flex items-center text-xs">
                  <SortDesc className="w-3.5 h-3.5 mr-2 text-gray-400" />
                  {getSortLabel(currentSort)}
                </span>
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <div className="px-2 py-1.5 text-xs font-semibold text-gray-500">
                SORT BY NAME
              </div>
              <DropdownMenuItem onClick={() => onSortChange("name_asc")}>
                <ArrowDownAZ className="w-4 h-4 mr-2" /> Name (A-Z)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("name_desc")}>
                <ArrowUpAZ className="w-4 h-4 mr-2" /> Name (Z-A)
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-xs font-semibold text-gray-500">
                SORT BY DATE
              </div>
              <DropdownMenuItem onClick={() => onSortChange("date_desc")}>
                <Calendar className="w-4 h-4 mr-2" /> Newest First
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("date_asc")}>
                <Calendar className="w-4 h-4 mr-2" /> Oldest First
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-xs font-semibold text-gray-500">
                SORT BY SIZE
              </div>
              <DropdownMenuItem onClick={() => onSortChange("size_desc")}>
                <HardDrive className="w-4 h-4 mr-2" /> Size (Largest)
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onSortChange("size_asc")}>
                <HardDrive className="w-4 h-4 mr-2" /> Size (Smallest)
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Search Input */}
          <div className="relative flex-1 max-w-md">
            <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input
              type="text"
              placeholder="Search assets..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-10 pr-4 py-2 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
            />
            {searchQuery && (
              <button
                onClick={() => setSearchQuery("")}
                className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active Filters Display */}
      {activeFilters.length > 0 && (
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-xs text-gray-500">Active filters:</span>
          {activeFilters.map((filter) => {
            const option = filterOptions.find((opt) => opt.value === filter);
            const Icon = option?.icon || File;
            return (
              <Badge
                key={filter}
                variant="secondary"
                className="bg-primary/10 text-primary border border-primary/20 pl-2 pr-1 py-1 flex items-center gap-1"
              >
                <Icon className="w-3 h-3" />
                {option?.label || filter}
                <button
                  onClick={() => toggleFilter(filter)}
                  className="ml-1 hover:bg-orange-200 rounded-full p-0.5"
                >
                  <X className="w-3 h-3" />
                </button>
              </Badge>
            );
          })}
        </div>
      )}
    </div>
  );
}
