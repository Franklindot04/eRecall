import type { Metadata } from "next";

import { MemoriesView } from "@/components/memories-view";

export const metadata: Metadata = {
  title: "Memories - eRecall",
};

export default function MemoriesPage() {
  return (
    <div className="thin-scrollbar min-h-0 flex-1 overflow-y-auto">
      <MemoriesView />
    </div>
  );
}
