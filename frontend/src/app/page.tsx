import { Suspense } from "react";

import { Chat } from "@/components/chat";
import { SiteHeader } from "@/components/site-header";

export default function Home() {
  return (
    <div className="flex h-screen flex-col">
      <SiteHeader />
      <main className="flex min-h-0 flex-1">
        <Suspense fallback={<p className="p-4 text-sm text-zinc-500">Loading...</p>}>
          <Chat />
        </Suspense>
      </main>
    </div>
  );
}
