"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Gauge, TriangleAlert } from "lucide-react";
import { loadServerCpu } from "../client";
import { cpuTime, PLAN_CPU_HOURS, readUsage, windowDays, WINDOW_DAYS, type ServerCpuRow, type Usage } from "../logic";

const PLAN_MS = PLAN_CPU_HOURS * 60 * 60 * 1000;

/** The parts that aren't a route's path, as the page names them. */
const PART_NAMES: Partial<Record<string, string>> = {
  pages: "Page rendering",
  proxy: "Proxy",
};

const dayLabel = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });
const percent = (share: number) => `${Math.round(share * 100).toString()}%`;
/** A part's share of the whole as written: one that would round to none says so. */
const shareOfWhole = (share: number) => (share > 0 && share < 0.005 ? "<1%" : percent(share));

/** The server CPU the site has used over the hosting plan's window, beside what the plan includes. */
export function ServerCpu() {
  const [days] = useState(() => windowDays(new Date()));
  const [rows, setRows] = useState<ServerCpuRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    loadServerCpu(days[0])
      .then(setRows)
      .catch((problem: unknown) => {
        console.error(problem);
        setError("Couldn't read the meter");
      });
  }, [days]);

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-6 px-4 py-6">
      <header className="flex flex-wrap items-center gap-3">
        <span className="rounded-md bg-surface-elevated p-2 text-brand-orange">
          <Gauge size={28} aria-hidden />
        </span>
        <h1 className="text-3xl font-bold">
          Server <span className="text-brand-blue">CPU</span>
        </h1>
      </header>

      {error !== null && (
        <p role="alert" className="rounded-md border-2 border-brand-pink px-3 py-2 text-sm text-brand-pink">
          {error}
        </p>
      )}
      {rows === null && error === null && <p className="py-12 text-center text-text-muted">Reading…</p>}
      {rows !== null && <Reading usage={readUsage(rows, days)} />}
    </div>
  );
}

/** A reading, drawn: the total against the plan, the days, and the parts. */
export function Reading({ usage }: { usage: Usage }) {
  const over = usage.cpuMs > PLAN_MS;
  const used = cpuTime(usage.cpuMs);
  return (
    <>
      <section className="flex flex-col gap-2">
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="text-5xl font-bold tabular-nums">{used}</span>
          <span className="text-xl text-text-secondary">of {PLAN_CPU_HOURS.toString()}h</span>
          {over && (
            <span className="flex items-center gap-1 text-sm font-bold text-brand-pink">
              <TriangleAlert size={16} aria-hidden />
              Over the plan
            </span>
          )}
        </p>
        <div
          role="meter"
          aria-label={`Server CPU used in the last ${WINDOW_DAYS.toString()} days`}
          aria-valuemin={0}
          aria-valuemax={PLAN_MS}
          aria-valuenow={Math.min(usage.cpuMs, PLAN_MS)}
          aria-valuetext={`${used} of ${PLAN_CPU_HOURS.toString()} hours`}
          className="h-3 overflow-hidden rounded-full bg-surface-elevated"
        >
          <span className="block h-full rounded-full bg-brand-orange" style={{ width: percent(Math.min(1, usage.cpuMs / PLAN_MS)) }} />
        </div>
        <p className="text-xs text-text-muted">
          The last {WINDOW_DAYS.toString()} days, beside the {PLAN_CPU_HOURS.toString()} hours the hosting plan includes
        </p>
      </section>

      {usage.parts.length === 0 ? (
        <p className="py-8 text-center text-text-muted">Nothing metered in these days yet.</p>
      ) : (
        <>
          <Days days={usage.days} />
          <Parts usage={usage} />
        </>
      )}
      <Counts />
    </>
  );
}

/** A column a day, on one baseline, each to the busiest day's height. */
function Days({ days }: { days: Usage["days"] }) {
  const most = Math.max(...days.map((d) => d.cpuMs));
  return (
    <section className="flex flex-col gap-1.5">
      <h2 className="text-lg font-bold">By day</h2>
      <p className="text-xs text-text-muted">Busiest day {cpuTime(most)}</p>
      <ol aria-label="Server CPU by day" className="flex h-24 items-end gap-0.5 border-b border-border-default">
        {days.map(({ day, cpuMs }) => {
          const label = `${dayLabel(day)}: ${cpuTime(cpuMs)}`;
          return (
            <li key={day} aria-label={label} title={label} className="flex h-full max-w-6 flex-1 items-end hover:bg-surface-secondary">
              {cpuMs > 0 && <span className="block min-h-px w-full rounded-t bg-brand-orange" style={{ height: percent(cpuMs / most) }} />}
            </li>
          );
        })}
      </ol>
      <div className="flex justify-between text-[10px] text-text-muted" aria-hidden>
        <span>{dayLabel(days[0].day)}</span>
        <span>{dayLabel(days[days.length - 1].day)}</span>
      </div>
    </section>
  );
}

/** A name, its figures and a bar: every bar on the largest part's scale, a share's among them. */
function Bar({ name, figures, hint, share, faint }: { name: string; figures: string; hint: string; share: number; faint?: boolean }) {
  return (
    <div className="flex flex-col gap-1" title={hint}>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className={`min-w-0 break-words ${faint ? "text-text-secondary" : "font-bold"}`}>{name}</span>
        <span className="shrink-0 tabular-nums text-text-secondary">{figures}</span>
      </div>
      <div className={`overflow-hidden rounded-full bg-surface-elevated ${faint ? "h-1.5" : "h-2"}`}>
        <span className={`block h-full rounded-full ${faint ? "bg-brand-orange/50" : "bg-brand-orange"}`} style={{ width: percent(share) }} />
      </div>
    </div>
  );
}

/** Where the CPU went: each entry point, the largest first, with the shares it measured inside it. */
function Parts({ usage }: { usage: Usage }) {
  const most = usage.parts[0].cpuMs;
  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-lg font-bold">By part</h2>
      <ul className="flex flex-col gap-3">
        {usage.parts.map((part) => (
          <li key={part.part} className="flex flex-col gap-2">
            <Bar
              name={PART_NAMES[part.part] ?? part.part}
              figures={`${cpuTime(part.cpuMs)} · ${shareOfWhole(part.cpuMs / usage.cpuMs)}`}
              hint={`${part.events.toLocaleString()} reports`}
              share={part.cpuMs / most}
            />
            {part.shares.length > 0 && (
              <ul className="ml-4 flex flex-col gap-2">
                {part.shares.map((share) => (
                  <li key={share.share}>
                    <Bar
                      name={share.share}
                      figures={`${cpuTime(share.cpuMs)} · ${cpuTime(share.cpuMs / share.events)} each`}
                      hint={`${share.events.toLocaleString()} times`}
                      share={share.cpuMs / most}
                      faint
                    />
                  </li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the figure is, and what it can't see. */
function Counts() {
  return (
    <details className="group rounded-md bg-surface-secondary px-3 py-2 text-sm text-text-secondary">
      <summary className="flex min-h-7 cursor-pointer list-none items-center justify-between font-bold text-text-primary [&::-webkit-details-marker]:hidden">
        What this counts
        <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
      </summary>
      <ul className="flex list-disc flex-col gap-1.5 py-2 pl-5">
        <li>The site&apos;s own meter. Each server instance adds up the CPU time its process used and reports it once a response is out, under the name of the route, page rendering or proxy that reported.</li>
        <li>One instance serving two requests at once shares their CPU between their names. A share inside a part, such as a Risk bot, is measured on its own and is exact.</li>
        <li>It can&apos;t see pages and files served as built, image optimisation, builds, or anything else on the hosting account.</li>
        <li>It reads low by what an instance held when it stopped: under a quarter of a second each.</li>
        <li>The hosting dashboard&apos;s figure is the true one.</li>
      </ul>
    </details>
  );
}
