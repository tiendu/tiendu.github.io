---
title: "Building a Windows VM I Can Debug"
date: 2026-10-13
updatedDate: 2026-12-23
description: "How I tracked down a stuck Windows installation in QEMU and kept enough of a failed run to inspect it later."
topic: "Engineering Notes"
keywords:
  - "Windows"
  - "QEMU"
  - "PowerShell"
  - "virtualization"
  - "unattended installation"
  - "troubleshooting"
  - "build automation"
urlSlug: "building-a-windows-vm-i-can-debug"
pinned: false
---

One of the more annoying bugs in my unattended Windows installation was that I kept pressing the space bar.

Well, a script did.

I wanted to rebuild a Windows VM in QEMU without sitting through Setup. When a run took too long, all I had on the host was a running QEMU process and a growing suspicion that I should have left the display on.

## One key too many

The installation media had a short prompt asking me to press a key to boot from it. Windows hadn't started yet, so there was nothing I could put in `Autounattend.xml` to answer that prompt.

QEMU's human monitor made it easy enough to send Space.

```text
sendkey spc
```

The trouble was timing. The monitor could accept commands before the guest was ready for input. Sending the key a few times gave me a better chance of catching the prompt.

It also gave me a good chance of catching whatever came next.

When I looked at the desktop, Setup was waiting for someone to confirm whether to cancel the installation. The extra key presses seemed to have reached the installer. I could have given that VM another hour and it would have been just as stuck.

I shortened the burst and checked the boot sequence with the display on. On subsequent boots I wanted the installed system to come up from disk, so the helper had no business pressing Space again.

## Getting the first log line out

Once Setup got past that screen, I wanted the guest to tell me which step it had reached. I could send a short message over TCP to a listener on the host.

There was a small problem with putting the network driver installation in the provisioning script. I wanted logs from the part of the script that ran before the network driver installation.

Windows Setup supports a `$WinPEDriver$` folder on accessible installation media. Setup can find drivers there and add them to the installed system.

I put the full NetKVM package for the guest architecture there, including the INF, catalog and driver binaries. On the installation media the layout looked roughly like this.

```text
Autounattend.xml
$WinPEDriver$/
    network/
        ...
```

That got the driver into the installed system early enough for my first-login script. Anything that needs networking before Setup processes those drivers is a separate problem.

For a long installer, I'd like two messages. One just before launching it and another with the exit code when it returns. If the second line never arrives, at least I know where to start looking.

## Which drive is it on?

I also stopped hardcoding the drive letter of the volume holding the provisioning script. On a VM where I control the attached media, a small marker file works well enough.

```powershell
$volumes = @(
    Get-PSDrive -PSProvider FileSystem | Where-Object {
        Test-Path -LiteralPath (Join-Path $_.Root 'demo-volume.tag')
    }
)

if ($volumes.Count -ne 1) {
    throw "Expected one demo volume; found $($volumes.Count)"
}

$script = Join-Path $volumes[0].Root 'prepare-demo.ps1'
if (-not (Test-Path -LiteralPath $script -PathType Leaf)) {
    throw 'The demo setup script is missing'
}

& $script
```

I want exactly one match. If I accidentally leave two versions of the media attached, I'd much rather find that out at boot than spend the afternoon debugging a script I edited yesterday and never ran.

## Keeping the failed run

I used a base image for Windows and common tools, with a separate script for the workload. This let me change the workload without reinstalling Windows, although changes to system dependencies could still require a new base image.

A separate working disk is handy for archives, extracted files and build output. It also gives me another way to lose the evidence. If the next run formats that disk on startup, keeping the disk image buys me very little.

For a failed run I want the actual OS disk and working disk, along with the launch arguments that tell me how they were attached. I can then open the same installation with a display and look at the files Windows left behind.

I wait for the original QEMU process to exit before reopening those disks. A successful reply to a QMP `system_powerdown` request only tells me QEMU accepted the request. Windows may still be shutting down.

Reopening the disks gives me the files. The dialog I was looking for earlier would be gone. If I need to see what's on the screen right now, I need display access to the running guest.

## Did it finish?

I keep three questions separate when deciding whether to use the output of a run.

- Did the workload finish with an acceptable exit code?
- Did the guest produce the expected output for this run?
- Has QEMU exited so I can safely use the disks again?

A success file on a reused disk needs something tying it to the current run. Otherwise yesterday's successful build can pass today's checks before Windows even starts.

The first time I saw that confirmation dialog, I knew what to change in a few seconds. I'd like to keep those few seconds in the process, even if I automate everything else.
