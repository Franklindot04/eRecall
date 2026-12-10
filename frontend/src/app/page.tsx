import { Suspense } from "react";

import { Chat } from "@/components/chat";

export default function Home() {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-fg-faint">Loading...</p>}>
      <Chat />
    </Suspense>
  );
}
