// @ts-nocheck
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import {
  Search,
  LayoutDashboard,
  Compass,
  CalendarDays,
  Calendar,
  BarChart2,
  BarChart3,
  Users,
  IdCard,
  Mail,
  MessageSquare,
  Receipt,
  Wallet,
  CalendarClock,
  Mic,
  CreditCard,
  Wallpaper,
  QrCode,
  Sliders,
  Shield,
  Coins,
  Tag,
  FileText,
  User,
  CornerDownLeft,
  X,
  Sun,
  Moon,
  Laptop,
  Plus,
  Zap,
  Globe,
  DollarSign,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useTheme } from "@/lib/useTheme";
import apiClient from "@/lib/apiClient";
import { listEvents } from "@/lib/eventsService";
import toast from "react-hot-toast";

type SearchCategory =
  | "Navigation"
  | "Brand Kit"
  | "Settings"
  | "Events"
  | "Contacts"
  | "Actions";

type SearchItem = {
  id: string;
  title: string;
  subtitle?: string;
  category: SearchCategory;
  keywords: string[];
  path?: string;
  icon: any;
  iconBg?: string;
  iconColor?: string;
  badge?: string;
  onSelect?: () => void;
};

export function TopbarSearch() {
  const router = useRouter();
  const ws = useWorkspaceId();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = ws ?? userData?.active_workspace?.id;
  const { theme, setTheme, resolvedTheme } = useTheme();

  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);

  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Contacts are searched server-side, so debounce the query before fetching
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query.trim()), 250);
    return () => clearTimeout(t);
  }, [query]);

  // Fetch workspace events dynamically for live search
  const { data: eventsData } = useSWR(
    workspaceId ? ["search-events", workspaceId] : null,
    async () => {
      try {
        const res = await listEvents(workspaceId, {
          segment: "all",
          page_size: 500,
        });
        return Array.isArray(res?.results)
          ? res.results
          : Array.isArray(res)
            ? res
            : [];
      } catch {
        return [];
      }
    },
    { revalidateOnFocus: false, dedupingInterval: 30000 },
  );

  const eventsList = eventsData || [];

  const { data: leadsData, isValidating: leadsLoading } = useSWR(
    workspaceId && debouncedQuery.length >= 2
      ? ["search-leads", workspaceId, debouncedQuery]
      : null,
    async () => {
      try {
        const res = await apiClient.get(`/v1/${workspaceId}/leads/`, {
          params: { search: debouncedQuery, page_size: 8 },
        });
        const data = res?.results ?? res?.data ?? res;
        return Array.isArray(data) ? data : [];
      } catch {
        return [];
      }
    },
    { revalidateOnFocus: false, keepPreviousData: true },
  );

  // Static searchable catalog
  const staticItems: SearchItem[] = useMemo(() => {
    const w = (p: string) => workspacePath(workspaceId, p);

    return [
      // Navigation & Core Pages
      {
        id: "nav-dashboard",
        title: "Dashboard",
        subtitle: "Overview metrics & active event performance",
        category: "Navigation",
        keywords: ["home", "dashboard", "overview", "metrics", "stats", "performance"],
        path: w("/dashboard"),
        icon: LayoutDashboard,
        iconBg: "bg-orange-50",
        iconColor: "text-orange-600",
      },
      {
        id: "nav-discover",
        title: "Discover Events",
        subtitle: "Find, explore and bookmark industry events",
        category: "Navigation",
        keywords: ["discover", "explore", "search", "events", "industry", "conferences"],
        path: w("/discover"),
        icon: Compass,
        iconBg: "bg-blue-50",
        iconColor: "text-blue-600",
      },
      {
        id: "nav-events",
        title: "All Events",
        subtitle: "Full workspace events catalog and attendee lists",
        category: "Navigation",
        keywords: ["events", "all events", "catalog", "conferences", "shows", "meetups"],
        path: w("/events"),
        icon: CalendarDays,
        iconBg: "bg-indigo-50",
        iconColor: "text-indigo-600",
      },
      {
        id: "nav-calendar",
        title: "Event Calendar",
        subtitle: "Month, week and list timeline of all events",
        category: "Navigation",
        keywords: ["calendar", "schedule", "timeline", "dates", "agenda"],
        path: w("/calendar"),
        icon: Calendar,
        iconBg: "bg-purple-50",
        iconColor: "text-purple-600",
      },
      {
        id: "nav-reports",
        title: "Event Reports",
        subtitle: "Attendance, conversion & pipeline reports",
        category: "Navigation",
        keywords: ["reports", "event reports", "analytics", "stats", "export"],
        path: w("/events?segment=reports"),
        icon: BarChart2,
        iconBg: "bg-emerald-50",
        iconColor: "text-emerald-600",
      },
      {
        id: "nav-leads",
        title: "Leads & Contacts",
        subtitle: "Captured booth visitors and contact records",
        category: "Navigation",
        keywords: ["leads", "contacts", "visitors", "prospects", "attendees", "people", "cards"],
        path: w("/leads"),
        icon: Users,
        iconBg: "bg-teal-50",
        iconColor: "text-teal-600",
      },
      {
        id: "nav-campaigns",
        title: "Email Campaigns",
        subtitle: "Post-event email outreach & sequences",
        category: "Navigation",
        keywords: ["campaigns", "email campaigns", "reach", "sequences", "outreach", "templates"],
        path: w("/email-campaigns"),
        icon: Mail,
        iconBg: "bg-rose-50",
        iconColor: "text-rose-600",
      },
      {
        id: "nav-inbox",
        title: "Campaign Inbox",
        subtitle: "Inbound replies and prospect messages",
        category: "Navigation",
        keywords: ["inbox", "replies", "messages", "email replies", "responses"],
        path: w("/email-campaigns/inbox"),
        icon: MessageSquare,
        iconBg: "bg-pink-50",
        iconColor: "text-pink-600",
      },
      {
        id: "nav-expenses",
        title: "All Expenses",
        subtitle: "Track booth costs, travel & spend receipts",
        category: "Navigation",
        keywords: ["expenses", "spending", "receipts", "costs", "budget"],
        path: w("/expenses"),
        icon: Receipt,
        iconBg: "bg-amber-50",
        iconColor: "text-amber-600",
      },
      {
        id: "nav-budgets",
        title: "Expense Budgets",
        subtitle: "Allocated event budgets and tracking",
        category: "Navigation",
        keywords: ["budgets", "allocations", "finance", "event budget"],
        path: w("/expenses/budgets"),
        icon: Wallet,
        iconBg: "bg-yellow-50",
        iconColor: "text-yellow-700",
      },
      {
        id: "nav-insights",
        title: "Insights & Analytics",
        subtitle: "ROI, card views, scans, and conversion charts",
        category: "Navigation",
        keywords: ["insights", "analytics", "roi", "charts", "metrics", "graphs", "stats"],
        path: w("/insights"),
        icon: BarChart3,
        iconBg: "bg-cyan-50",
        iconColor: "text-cyan-600",
      },
      {
        id: "nav-demos",
        title: "Demo Bookings",
        subtitle: "Scheduled prospect meetings and calendar links",
        category: "Navigation",
        keywords: ["demo bookings", "meetings", "demos", "calendar", "schedule"],
        path: w("/demo-bookings"),
        icon: CalendarClock,
        iconBg: "bg-blue-50",
        iconColor: "text-blue-600",
      },
      {
        id: "nav-notetaker",
        title: "AI Note Taker",
        subtitle: "Meeting transcription and AI voice summaries",
        category: "Navigation",
        keywords: ["ai notetaker", "voice", "transcription", "audio", "notes", "summary"],
        path: w("/ai-notetaker"),
        icon: Mic,
        iconBg: "bg-violet-50",
        iconColor: "text-violet-600",
      },

      // Brand Kit Studio
      {
        id: "brand-business-card",
        title: "Business Cards",
        subtitle: "Digital vCards, 60+ templates & personal links",
        category: "Brand Kit",
        keywords: ["business card", "cards", "digital card", "vcard", "templates", "brand kit"],
        path: w("/business-card"),
        icon: CreditCard,
        iconBg: "bg-indigo-50",
        iconColor: "text-indigo-600",
        badge: "60+ styles",
      },
      {
        id: "brand-email-signature",
        title: "Email Signatures",
        subtitle: "HTML email signatures & brand footers for team",
        category: "Brand Kit",
        keywords: ["email signature", "signatures", "footer", "html", "gmail", "outlook", "brand kit"],
        path: w("/email-signature"),
        icon: Mail,
        iconBg: "bg-rose-50",
        iconColor: "text-rose-600",
      },
      {
        id: "brand-virtual-backgrounds",
        title: "Virtual Backgrounds",
        subtitle: "Zoom, Teams and Meet backdrops with card QR",
        category: "Brand Kit",
        keywords: ["virtual backgrounds", "zoom", "teams", "meet", "wallpaper", "backdrop", "qr", "brand kit"],
        path: w("/virtual-backgrounds"),
        icon: Wallpaper,
        iconBg: "bg-emerald-50",
        iconColor: "text-emerald-600",
      },
      {
        id: "brand-qr-code",
        title: "QR Codes",
        subtitle: "Dynamic branded QR code styles with analytics",
        category: "Brand Kit",
        keywords: ["qr codes", "qr", "barcode", "scan", "generator", "brand kit"],
        path: w("/qr-code"),
        icon: QrCode,
        iconBg: "bg-cyan-50",
        iconColor: "text-cyan-600",
      },

      // Settings
      {
        id: "set-general",
        title: "General Settings",
        subtitle: "Workspace preferences and creative studio",
        category: "Settings",
        keywords: ["general settings", "settings", "preferences", "config", "options"],
        path: w("/settings/general"),
        icon: Sliders,
        iconBg: "bg-gray-100",
        iconColor: "text-gray-700",
      },
      {
        id: "set-workspace",
        title: "Workspace Details",
        subtitle: "Company name, website domain & description",
        category: "Settings",
        keywords: ["workspace details", "company", "domain", "currency", "details", "name"],
        path: w("/settings/general?section=workspace"),
        icon: Globe,
        iconBg: "bg-amber-50",
        iconColor: "text-amber-600",
      },
      {
        id: "set-theme",
        title: "Interface Theme",
        subtitle: "Switch between Light, Dark, or System mode",
        category: "Settings",
        keywords: ["interface theme", "theme", "dark mode", "light mode", "appearance"],
        path: w("/settings/general?section=theme"),
        icon: Sun,
        iconBg: "bg-violet-50",
        iconColor: "text-violet-600",
      },
      {
        id: "set-enrichment",
        title: "Lead Enrichment",
        subtitle: "Configure automated email and phone finding",
        category: "Settings",
        keywords: ["lead enrichment", "email finder", "phone finder", "enrichment"],
        path: w("/settings/general?section=enrichment"),
        icon: Zap,
        iconBg: "bg-blue-50",
        iconColor: "text-blue-600",
      },
      {
        id: "set-team",
        title: "Team Members",
        subtitle: "Invite members, manage access and permissions",
        category: "Settings",
        keywords: ["team", "members", "users", "collaborators", "invite", "admin"],
        path: w("/settings/team"),
        icon: Users,
        iconBg: "bg-indigo-50",
        iconColor: "text-indigo-600",
      },
      {
        id: "set-currencies",
        title: "Currencies",
        subtitle: "Set base workspace currency and exchange rates",
        category: "Settings",
        keywords: ["currency", "currencies", "money", "usd", "eur", "gbp", "fx"],
        path: w("/settings/currencies"),
        icon: DollarSign,
        iconBg: "bg-emerald-50",
        iconColor: "text-emerald-600",
      },
      {
        id: "set-plans",
        title: "Plans & Credits",
        subtitle: "Subscription tier, credit balance & billing",
        category: "Settings",
        keywords: ["plans", "billing", "credits", "subscription", "upgrade", "pricing"],
        path: w("/settings/plans"),
        icon: Coins,
        iconBg: "bg-amber-50",
        iconColor: "text-amber-600",
      },
      {
        id: "set-roles",
        title: "Roles & Permissions",
        subtitle: "Custom role definitions and module permissions",
        category: "Settings",
        keywords: ["roles", "permissions", "security", "access control"],
        path: w("/settings/roles-permissions"),
        icon: Shield,
        iconBg: "bg-red-50",
        iconColor: "text-red-600",
      },
      {
        id: "set-integrations",
        title: "Integrations",
        subtitle: "Connect HubSpot, Salesforce, Pipedrive & CRMs",
        category: "Settings",
        keywords: ["integrations", "crm", "hubspot", "salesforce", "pipedrive", "webhook"],
        path: w("/settings/integrations"),
        icon: Zap,
        iconBg: "bg-yellow-50",
        iconColor: "text-yellow-600",
      },
      {
        id: "set-tags",
        title: "Tags & Categories",
        subtitle: "Manage tags for categorization and filtering",
        category: "Settings",
        keywords: ["tags", "labels", "categories", "filters"],
        path: w("/settings/tags"),
        icon: Tag,
        iconBg: "bg-pink-50",
        iconColor: "text-pink-600",
      },
      {
        id: "set-forms",
        title: "Registration Forms",
        subtitle: "Custom lead capture and event registration forms",
        category: "Settings",
        keywords: ["forms", "capture forms", "registration", "surveys"],
        path: w("/settings/forms"),
        icon: FileText,
        iconBg: "bg-teal-50",
        iconColor: "text-teal-600",
      },
      {
        id: "set-profile",
        title: "My Profile",
        subtitle: "Personal user account details and password",
        category: "Settings",
        keywords: ["profile", "account", "me", "avatar", "password", "email"],
        path: w("/settings/profile"),
        icon: User,
        iconBg: "bg-blue-50",
        iconColor: "text-blue-600",
      },

      // Quick Actions
      {
        id: "act-theme-toggle",
        title: `Switch to ${resolvedTheme === "dark" ? "Light" : "Dark"} Mode`,
        subtitle: `Currently in ${theme} mode. Click to switch`,
        category: "Actions",
        keywords: ["toggle theme", "dark mode", "light mode", "theme", "appearance"],
        icon: resolvedTheme === "dark" ? Sun : Moon,
        iconBg: resolvedTheme === "dark" ? "bg-amber-500/10" : "bg-violet-500/10",
        iconColor: resolvedTheme === "dark" ? "text-amber-500" : "text-violet-500",
        onSelect: () => {
          const next = resolvedTheme === "dark" ? "light" : "dark";
          setTheme(next);
          toast.success(`Theme switched to ${next} mode`);
        },
      },
      {
        id: "act-theme-system",
        title: "Use System Theme",
        subtitle: "Sync automatically with device appearance",
        category: "Actions",
        keywords: ["system theme", "auto theme", "device theme", "os theme"],
        icon: Laptop,
        iconBg: "bg-blue-500/10",
        iconColor: "text-blue-500",
        onSelect: () => {
          setTheme("system");
          toast.success("Theme set to sync with system appearance");
        },
      },
      {
        id: "act-create-event",
        title: "Create New Event",
        subtitle: "Add a new conference, exhibition or meetup",
        category: "Actions",
        keywords: ["create event", "new event", "add event"],
        path: w("/events"),
        icon: Plus,
        iconBg: "bg-primary/10",
        iconColor: "text-primary",
      },
    ];
  }, [workspaceId, theme, resolvedTheme, setTheme]);

  // Convert live workspace events to search items
  const eventItems: SearchItem[] = useMemo(() => {
    if (!eventsList || !eventsList.length) return [];
    return eventsList.map((e: any) => ({
      id: `event-${e.id}`,
      title: e.name || "Untitled Event",
      subtitle: e.start_date
        ? `${new Date(e.start_date).toLocaleDateString(undefined, {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}${e.location ? ` • ${e.location}` : ""}`
        : e.location || "Event details",
      category: "Events" as SearchCategory,
      keywords: [
        e.name || "",
        e.description || "",
        e.location || "",
        e.industry || "",
        "event",
      ],
      path: workspacePath(workspaceId, `/${e.id}`),
      icon: CalendarDays,
      iconBg: "bg-indigo-50",
      iconColor: "text-indigo-600",
      badge: e.status || "Event",
    }));
  }, [eventsList, workspaceId]);

  // Server-side contact matches (already filtered by the API)
  const leadItems: SearchItem[] = useMemo(() => {
    if (!debouncedQuery || debouncedQuery.length < 2) return [];
    return (leadsData || []).map((l: any) => {
      const name =
        l.display_name ||
        [l.first_name, l.last_name].filter(Boolean).join(" ") ||
        l.email ||
        "Unnamed contact";
      return {
        id: `lead-${l.id}`,
        title: name,
        subtitle: [l.company, l.email].filter(Boolean).join(" • ") || "Contact",
        category: "Contacts" as SearchCategory,
        keywords: [],
        path: workspacePath(workspaceId, `/leads/${l.slug || l.id}`),
        icon: User,
        iconBg: "bg-teal-50",
        iconColor: "text-teal-600",
      };
    });
  }, [leadsData, debouncedQuery, workspaceId]);

  // Combined all items
  const allItems = useMemo(
    () => [...staticItems, ...eventItems],
    [staticItems, eventItems],
  );

  // Filtered results
  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Results only appear once the user starts typing.
    if (!q) return [];

    const localMatches = allItems.filter((item) => {
      const matchTitle = item.title.toLowerCase().includes(q);
      const matchSubtitle = item.subtitle?.toLowerCase().includes(q);
      const matchCategory = item.category.toLowerCase().includes(q);
      const matchKeywords = item.keywords.some((k) =>
        k.toLowerCase().includes(q),
      );
      return matchTitle || matchSubtitle || matchCategory || matchKeywords;
    });
    return [...localMatches, ...leadItems];
  }, [allItems, leadItems, query]);

  // Reset selected index when query changes
  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  // Close dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Global shortcut (⌘K or Ctrl+K or /) to focus the topbar search bar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // ⌘K or Ctrl+K
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
        return;
      }

      // Open on '/' if not typing in an input
      if (
        e.key === "/" &&
        document.activeElement !== inputRef.current &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  // Keyboard navigation inside search dropdown
  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === "ArrowDown" || e.key === "Enter") {
        setIsOpen(true);
        return;
      }
    }

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        prev < filteredItems.length - 1 ? prev + 1 : 0,
      );
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((prev) =>
        prev > 0 ? prev - 1 : filteredItems.length - 1,
      );
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (filteredItems[selectedIndex]) {
        handleSelectItem(filteredItems[selectedIndex]);
      }
    } else if (e.key === "Escape") {
      e.preventDefault();
      setIsOpen(false);
      inputRef.current?.blur();
    }
  };

  const handleSelectItem = useCallback(
    (item: SearchItem) => {
      setIsOpen(false);
      setQuery("");
      inputRef.current?.blur();

      if (item.onSelect) {
        item.onSelect();
        return;
      }

      if (item.path) {
        router.push(item.path);
      }
    },
    [router],
  );

  // Auto-scroll selected item into view
  useEffect(() => {
    if (!listRef.current || !isOpen) return;
    const activeEl = listRef.current.querySelector(
      `[data-item-index="${selectedIndex}"]`,
    );
    if (activeEl) {
      activeEl.scrollIntoView({ block: "nearest" });
    }
  }, [selectedIndex, isOpen]);

  return (
    <div ref={containerRef} className="relative w-full">
      {/* Real Topbar Search Bar Input */}
      <div
        className={cn(
          "group relative flex items-center w-full rounded-xl transition-all duration-200",
          isOpen
            ? "border border-gray-300 dark:border-border bg-white dark:bg-card ring-4 ring-gray-950/5 dark:ring-white/5 shadow-xs"
            : "border border-gray-200/80 dark:border-border/80 bg-[#f7f8fa] dark:bg-card/60 hover:bg-[#f0f1f4] dark:hover:bg-card hover:border-gray-300/80 dark:hover:border-border shadow-2xs",
        )}
      >
        <Search
          className={cn(
            "h-4 w-4 ml-3.5 shrink-0 transition-colors",
            isOpen
              ? "text-gray-700 dark:text-gray-200"
              : "text-gray-400 dark:text-gray-500 group-hover:text-gray-600 dark:group-hover:text-gray-300",
          )}
        />
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleInputKeyDown}
          placeholder="Search pages, events, contacts..."
          className="h-9 w-full bg-transparent px-3 text-[13px] text-gray-900 dark:text-foreground placeholder:text-gray-400 dark:placeholder:text-muted-foreground outline-none border-none focus:ring-0 font-normal"
        />
        {query ? (
          <button
            type="button"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="mr-2.5 p-1 rounded-md text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : (
          <kbd className="hidden sm:inline-flex mr-3 items-center gap-0.5 rounded-md border border-gray-200 dark:border-border bg-white/90 dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-400 dark:text-gray-400 shadow-2xs pointer-events-none">
            <span className="text-[11px]">⌘</span>K
          </kbd>
        )}
      </div>

      {/* Inline Search Results Dropdown (Attached directly below search bar) */}
      {isOpen && query.trim() && (
        <div className="absolute top-full left-0 right-0 mt-2 z-50 rounded-2xl border border-gray-200/80 dark:border-border bg-white/98 dark:bg-card/98 backdrop-blur-xl p-1.5 shadow-[0_16px_40px_rgba(0,0,0,0.08),0_2px_6px_rgba(0,0,0,0.03)] dark:shadow-[0_16px_40px_rgba(0,0,0,0.5)] overflow-hidden animate-in fade-in-0 zoom-in-95 origin-top">
          <div
            ref={listRef}
            className="max-h-[380px] overflow-y-auto divide-y divide-gray-50/80 dark:divide-slate-800/80"
          >
            {filteredItems.length === 0 && leadsLoading ? (
              <div className="py-10 text-center px-4 text-[11px] text-gray-400 dark:text-muted-foreground">
                Searching…
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="py-10 text-center px-4">
                <Search className="mx-auto h-6 w-6 text-gray-300 dark:text-gray-600" />
                <p className="mt-2 text-xs font-semibold text-gray-900 dark:text-foreground">
                  No results found for &ldquo;{query}&rdquo;
                </p>
                <p className="mt-0.5 text-[11px] text-gray-400 dark:text-muted-foreground">
                  Try searching for &ldquo;events&rdquo;, a contact name, &ldquo;business cards&rdquo;, &ldquo;expenses&rdquo;, or &ldquo;theme&rdquo;.
                </p>
              </div>
            ) : (
              <div className="space-y-0.5 p-0.5">
                {filteredItems.map((item, index) => {
                  const isSelected = selectedIndex === index;
                  const Icon = item.icon;

                  return (
                    <button
                      key={item.id}
                      data-item-index={index}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        handleSelectItem(item);
                      }}
                      onMouseEnter={() => setSelectedIndex(index)}
                      className={cn(
                        "group relative flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors cursor-pointer",
                        isSelected
                          ? "bg-gray-100/90 dark:bg-slate-800/90 text-gray-900 dark:text-foreground"
                          : "text-gray-700 dark:text-gray-300 hover:bg-gray-50/80 dark:hover:bg-slate-800/50",
                      )}
                    >
                      {/* Icon */}
                      <div
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-colors",
                          isSelected
                            ? "bg-white dark:bg-slate-700 text-gray-900 dark:text-foreground shadow-2xs border border-gray-200/60 dark:border-border"
                            : "bg-gray-100/80 dark:bg-slate-800 text-gray-500 dark:text-gray-400 group-hover:bg-gray-200/70 dark:group-hover:bg-slate-700 group-hover:text-gray-800 dark:group-hover:text-foreground",
                        )}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </div>

                      {/* Text details */}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={cn(
                              "text-[13px] font-medium truncate",
                              isSelected
                                ? "text-gray-950 dark:text-white font-semibold"
                                : "text-gray-800 dark:text-gray-200",
                            )}
                          >
                            {item.title}
                          </span>
                          {item.badge && (
                            <span className="inline-flex items-center rounded-full bg-indigo-50 dark:bg-indigo-950/50 px-1.5 py-0.2 text-[9px] font-semibold text-indigo-600 dark:text-indigo-400 border border-indigo-100/80 dark:border-indigo-800/50 shrink-0">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        {item.subtitle && (
                          <p className="text-[11px] text-gray-400 dark:text-muted-foreground truncate leading-tight mt-0.5">
                            {item.subtitle}
                          </p>
                        )}
                      </div>

                      {/* Category Pill & Enter Indicator */}
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="hidden sm:inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-medium bg-gray-100/80 dark:bg-slate-800 text-gray-500 dark:text-gray-400 border border-gray-200/50 dark:border-border">
                          {item.category}
                        </span>

                        <span
                          className={cn(
                            "inline-flex items-center gap-1 text-[11px] font-medium transition-opacity",
                            isSelected
                              ? "opacity-100 text-gray-600 dark:text-gray-300"
                              : "opacity-0 text-gray-300 dark:text-gray-600 group-hover:opacity-75",
                          )}
                        >
                          <CornerDownLeft className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer shortcut hints */}
          <div className="flex items-center justify-between border-t border-gray-100 dark:border-border bg-gray-50/60 dark:bg-slate-900/60 px-3.5 py-2 text-[11px] text-gray-400 dark:text-muted-foreground rounded-b-xl">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <kbd className="rounded border border-gray-200 dark:border-border bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-300 shadow-2xs">
                  ↑↓
                </kbd>
                <span>Navigate</span>
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded border border-gray-200 dark:border-border bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-300 shadow-2xs">
                  ↵
                </kbd>
                <span>Select</span>
              </span>
              <span className="flex items-center gap-1">
                <kbd className="rounded border border-gray-200 dark:border-border bg-white dark:bg-slate-800 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:text-gray-300 shadow-2xs">
                  esc
                </kbd>
                <span>Dismiss</span>
              </span>
            </div>
            <span className="text-[10px] text-gray-400 dark:text-muted-foreground">
              {filteredItems.length} {filteredItems.length === 1 ? "result" : "results"}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
