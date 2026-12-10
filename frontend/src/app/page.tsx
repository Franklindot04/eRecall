import { BackendStatus } from "@/components/backend-status";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-4xl font-semibold tracking-tight">eRecall</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">
        A memory-first chat assistant that remembers what matters and lets you see,
        correct and delete it.
      </p>
      <BackendStatus />
    </main>
  );
}
