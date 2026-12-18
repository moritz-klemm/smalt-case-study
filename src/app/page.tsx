import Link from "next/link";
import { TenderOffer } from "@/components/TenderOffer";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 pt-6 pb-10 sm:px-6 sm:pt-10">
      <header className="flex flex-wrap items-baseline justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-balance sm:text-3xl">Angebot aus Ausschreibung</h1>
          <p className="mt-1 text-sm text-muted">In vier Schritten vom GAEB-Leistungsverzeichnis zum geprüften, bepreisten Angebot.</p>
        </div>
        <Link href="/playground" className="inline-flex min-h-11 items-center text-sm text-muted underline underline-offset-4 hover:text-foreground">
          Claude Playground
        </Link>
      </header>
      <TenderOffer />
    </main>
  );
}
