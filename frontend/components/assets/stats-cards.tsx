import {
  EventMetricGrid,
  EventMetricTile,
} from "@/components/shared/record/record-tab-ui";
import {
  HiOutlineDocument,
  HiOutlineFolder,
  HiOutlineServerStack,
} from "react-icons/hi2";

interface StatsCardsProps {
  stats: {
    totalFiles: number;
    folderCount: number;
    totalStorage: number;
    mostUsedType: string;
  };
  formatFileSize: (bytes: number) => string;
}

export function StatsCards({ stats, formatFileSize }: StatsCardsProps) {
  return (
    <EventMetricGrid columns={4}>
      <EventMetricTile
        label="Total files"
        value={stats.totalFiles}
        icon={HiOutlineDocument}
      />
      <EventMetricTile
        label="Folders"
        value={stats.folderCount}
        icon={HiOutlineFolder}
      />
      <EventMetricTile
        label="Storage used"
        value={formatFileSize(stats.totalStorage)}
        icon={HiOutlineServerStack}
      />
      <EventMetricTile
        label="Most used type"
        value={
          stats.mostUsedType === "None"
            ? "N/A"
            : stats.mostUsedType.slice(0, 15)
        }
        icon={HiOutlineDocument}
      />
    </EventMetricGrid>
  );
}
