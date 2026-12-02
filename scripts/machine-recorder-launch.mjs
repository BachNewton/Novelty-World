/**
 * Starts the machine's recorder (scripts/machine-recorder.mjs) holding none of its starter's handles.
 *
 *   node scripts/machine-recorder-launch.mjs <ledger folder>
 *
 * Node starts a child with every inheritable handle its parent holds, whatever its stdio says. A
 * recorder started straight from a run's slot would hold that run's redirected output files open for
 * as long as it lives, so a crashed run couldn't reopen them to resume. So a slot starts this
 * launcher, which lives a second or two, and Windows' WMI creates the recorder with none of them.
 * PowerShell makes the call, waited for here: it needs a console, which a detached process lacks,
 * and Node ends the children it hasn't detached when it exits.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ledger = process.argv[2];
if (ledger === undefined) throw new Error("usage: node scripts/machine-recorder-launch.mjs <ledger folder>");
const recorder = fileURLToPath(new URL("./machine-recorder.mjs", import.meta.url));
const quote = (s) => `'${s.replaceAll("'", "''")}'`;
const command = `"${process.execPath}" "${recorder}" "${ledger}"`;
const create =
  "$hidden = New-CimInstance -ClassName Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }; " +
  `$r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${quote(command)}; ` +
  `CurrentDirectory = ${quote(path.dirname(ledger))}; ProcessStartupInformation = $hidden }; exit $r.ReturnValue`;
spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", create], { stdio: "ignore", windowsHide: true });
