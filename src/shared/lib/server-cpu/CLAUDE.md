# The server's CPU meter

The site runs on Vercel's free plan, which includes four hours of function CPU over any thirty days for the whole account; passing an included limit can pause every project on it. This meter is the site's own count of that CPU, shown by the Server CPU tool (`src/projects/server-cpu/`). The hosting dashboard's figure is the true one; this is the one the owner can watch from the site, by part.

- **It is a reading, never a gate.** Nothing reads it to change what the site does: no route refuses, slows or swaps anything for what it reads. What to do about a high reading is the owner's call. It never fails its caller either: a write that fails is logged, and what it held waits for the next report.
- **An instance counts its whole process.** `process.cpuUsage()` covers everything a server instance did, so each report takes the CPU used since that instance's last report and attributes it to the entry point reporting (`instance-meter.ts`, pure). Every millisecond is counted once; one instance serving two requests at once shares their CPU between their names. The meter is one a process, kept on `globalThis`, because a route's bundle and the proxy's are separate copies of the module.
- **Every server entry point reports, under its own name**: a route handler calls `meterServerCpu("<its path>")` first, the root layout reports page rendering as `pages`, the proxy as `proxy`. A test in `src/app/` holds every handler to it. An instance no entry point reports from is never counted.
- **Reports run after the response** (`after`), so no request waits on the meter, and an instance writes only once it holds a quarter of a second of CPU, so a small request costs no write. An instance that stops holding less loses it: the meter reads low by under a quarter of a second for each instance that ends.
- **A part may measure shares of itself.** Code that brackets its own work (Risk's drive, round each bot's decision) notes it as a named share of its part (`noteCpuShare`). A share is inside its part's whole, never beside it, so totals sum the rows whose share is empty.
- **Only the hosting plan's CPU counts.** Reports do nothing off Vercel and during a build there: a dev machine's or a test server's CPU costs the plan nothing.
- **What it can't see:** pages and files served as built (no function runs), image optimisation, builds, anything else on the account, and whatever an instance used after its last report.

The table and its one writer are `supabase/server-cpu.sql`.
