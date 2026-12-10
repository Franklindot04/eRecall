import type { Metadata } from "next";

import { MemoryList } from "@/components/memory-list";
import { SiteHeader } from "@/components/site-header";

export const metadata: Metadata = {
  title: "Memories - eRecall",
};

export default function MemoriesPage() {
  return (
    <div className="flex h-screen flex-col">
      <SiteHeader />
      <main className="min-h-0 flex-1 overflow-y-auto">
        <MemoryList />
      </main>
    </div>
  );
}
