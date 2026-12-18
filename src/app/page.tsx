import { ClaudePlayground } from "@/components/ClaudePlayground";

export default function Home() {
  return (
    <main className="mx-auto flex h-dvh w-full max-w-3xl flex-col gap-6 px-6 py-8">
      <h1 className="text-3xl font-semibold tracking-tight">Smalt Case Study</h1>
      <ClaudePlayground />
    </main>
  );
}
