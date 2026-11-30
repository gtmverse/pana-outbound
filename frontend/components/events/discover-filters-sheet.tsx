// event-management/frontend/components/events/discover-filters-sheet.tsx
import { useState, useEffect } from "react";
import {
    Sheet,
    SheetContent,
    SheetHeader,
    SheetTitle,
} from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
    Select,
    SelectItem,
    SelectContent,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select"
import { Search, Settings2 } from "lucide-react";

const SORT_OPTIONS = [
    { value: "icp", label: "ICP fit" },
    { value: "date", label: "Start date" },
    { value: "budget", label: "Est. budget" },
    { value: "leads", label: "ICP leads" },
];

interface DiscoverFiltersSheetProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    workspaceId?: string;
    // Current filter values
    initialValues: {
        category: string;
        sort: string;
        minScore: string;
        budgetMax: string;
        dateFrom: string;
        dateTo: string;
        watchlistOnly: boolean;
    };
    // Callback when applying filters
    onApply: (values: {
        category: string;
        sort: string;
        minScore: string;
        budgetMax: string;
        dateFrom: string;
        dateTo: string;
        watchlistOnly: boolean;
    }) => void;
    onClear: () => void;
}

export function DiscoverFiltersSheet({
    open,
    onOpenChange,
    workspaceId,
    initialValues,
    onApply,
    onClear,
}: DiscoverFiltersSheetProps) {
    const [localCategory, setLocalCategory] = useState(initialValues.category);
    const [localSort, setLocalSort] = useState(initialValues.sort);
    const [localMinScore, setLocalMinScore] = useState(initialValues.minScore);
    const [localBudgetMax, setLocalBudgetMax] = useState(initialValues.budgetMax);
    const [localDateFrom, setLocalDateFrom] = useState(initialValues.dateFrom);
    const [localDateTo, setLocalDateTo] = useState(initialValues.dateTo);
    const [localWatchlistOnly, setLocalWatchlistOnly] = useState(
        initialValues.watchlistOnly
    );

    // Reset local state when sheet opens or initialValues change
    useEffect(() => {
        if (open) {
            setLocalCategory(initialValues.category);
            setLocalSort(initialValues.sort);
            setLocalMinScore(initialValues.minScore);
            setLocalBudgetMax(initialValues.budgetMax);
            setLocalDateFrom(initialValues.dateFrom);
            setLocalDateTo(initialValues.dateTo);
            setLocalWatchlistOnly(initialValues.watchlistOnly);
        }
    }, [open, initialValues]);

    const handleApply = () => {
        onApply({
            category: localCategory,
            sort: localSort,
            minScore: localMinScore,
            budgetMax: localBudgetMax,
            dateFrom: localDateFrom,
            dateTo: localDateTo,
            watchlistOnly: localWatchlistOnly,
        });
        onOpenChange(false);
    };

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-lg">
                <SheetHeader>
                    <SheetTitle>Filter Events</SheetTitle>
                </SheetHeader>

                <div className="mt-6 space-y-6">
                    {/* Category */}
                    <div className="space-y-2">
                        <Label>Category</Label>
                        <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                            <Input
                                type="text"
                                value={localCategory}
                                onChange={(e) => setLocalCategory(e.target.value)}
                                placeholder="e.g. fintech, SaaS"
                                className="pl-9"
                            />
                        </div>
                    </div>

                    {/* Sort */}
                    <div className="space-y-2">
                        <Label>Sort by</Label>
                        <Select value={localSort} onValueChange={setLocalSort}>
                            {
                                //@ts-ignore
                                <SelectTrigger>
                                    <SelectValue />
                                </SelectTrigger>
                            }
                            {
                                //@ts-ignore
                                <SelectContent>
                                    {SORT_OPTIONS.map((o) => (
                                        //@ts-ignore
                                        <SelectItem key={o.value} value={o.value}>
                                            {o.label}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            }
                        </Select>
                    </div>

                    {/* ICP */}
                    <div className="space-y-2">
                        <Label>Min ICP score</Label>
                        <Input
                            type="number"
                            min={0}
                            max={100}
                            value={localMinScore}
                            onChange={(e) => setLocalMinScore(e.target.value)}
                            placeholder="0-100"
                        />
                    </div>

                    {/* Budget */}
                    <div className="space-y-2">
                        <Label>Max budget ($)</Label>
                        <Input
                            type="number"
                            min={0}
                            value={localBudgetMax}
                            onChange={(e) => setLocalBudgetMax(e.target.value)}
                            placeholder="Any"
                        />
                    </div>

                    {/* Dates */}
                    <div className="space-y-2">
                        <Label>Date range</Label>
                        <div className="space-y-3">
                            <Input
                                type="date"
                                value={localDateFrom}
                                onChange={(e) => setLocalDateFrom(e.target.value)}
                            />
                            <Input
                                type="date"
                                value={localDateTo}
                                onChange={(e) => setLocalDateTo(e.target.value)}
                            />
                        </div>
                    </div>

                    {/* Watchlist */}
                    <div className="space-y-2">
                        <Label>Watchlist</Label>
                        <label className="flex items-center gap-3 rounded-xl border border-gray-200 p-3">
                            <Checkbox
                                checked={localWatchlistOnly}
                                onCheckedChange={(v) => setLocalWatchlistOnly(!!v)}
                            />
                            <span className="text-sm text-gray-700">Saved only</span>
                        </label>
                    </div>

                    {/* Footer Actions */}
                    <div className="flex gap-3 pt-4">
                        <Button variant="outline" className="flex-1" onClick={onClear}>
                            Clear Filters
                        </Button>
                        <Button className="flex-1" onClick={handleApply}>
                            Apply Filters
                        </Button>
                    </div>
                </div>
            </SheetContent>
        </Sheet>
    );
}