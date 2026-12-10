import { BackendStatus } from "@/components/backend-status";
import { Chat } from "@/components/chat";

export default function Home() {
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
        <div>
          <h1 className="text-lg font-semibold tracking-tight">eRecall</h1>
          <p className="text-xs text-zinc-500">A memory-first chat assistant.</p>
        </div>
        <BackendStatus />
      </header>
      <main className="flex min-h-0 flex-1">
        <Chat />
      </main>
    </div>
  );
}
