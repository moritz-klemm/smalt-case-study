import { ClaudePlayground } from "@/components/ClaudePlayground";

export default function Home() {
  return (
    <main className="mx-auto flex h-dvh w-full max-w-3xl flex-col gap-5 px-4 pt-6 pb-4 sm:px-6 sm:pt-10 sm:pb-6">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Smalt Case Study</h1>
        <p className="shrink-0 text-sm text-muted">Claude Opus 5.5</p>
      </header>
      <ClaudePlayground />
    </main>
  );
}
