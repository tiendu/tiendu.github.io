---
title: "Designing for Human Error"
date: 2026-08-21
updatedDate: 2026-12-23
description: "What I took from poka-yoke and jidoka when thinking about software guardrails, ordinary mistakes and containing failures."
topic: "Engineering Notes"
keywords:
  - "reliability engineering"
  - "poka-yoke"
  - "jidoka"
  - "guardrails"
  - "failure containment"
  - "incident response"
urlSlug: "designing-for-human-error"
pinned: false
---

I was thinking about industrial presses recently. There is a very simple difference between two machines that says a lot about how they were designed.

One press has a button. Put the material in place, move your hand away, press the button, and the ram comes down.

The safety instruction is straightforward:

> Keep your hand out of the press.

Another press has two controls, spaced far enough apart that the operator needs both hands to actuate them. The rule is still the same. You should not put your hand under the press.

But the machine no longer depends entirely on you remembering that rule.

## When safety depends on memory

That difference made me think of production systems I have worked with, particularly the ones that rely on someone remembering a manual check.

> Make sure you are in the correct AWS account before running this.

> Do not run this command against production.

> Remember to roll back if the error rate rises.

None of those instructions are necessarily wrong.

Each instruction relies on someone remembering and following it. I have made enough mistakes myself to appreciate how difficult it can be to do that consistently.

We get tired. We get interrupted. We copy the wrong command. We have two terminals open. We misunderstand what a script does. We do something safely a hundred times and become less careful on the hundred-and-first.

Where the consequences of a mistake are serious, I like to look for ways to reduce the system's reliance on perfect attention.

## The wrong terminal

There is a Japanese manufacturing term for this: **poka-yoke**. It is usually translated as mistake-proofing or error-proofing.

A connector that only fits in the correct orientation is poka-yoke. A machine that will not start while its guard is open is poka-yoke.

Suppose I have two terminals open. I'm checking an incident in production in one and cleaning up old test runs in staging in the other. I paste the cleanup command into the wrong window.

Here are three things the terminal might say.

```text
WARNING: PRODUCTION
```

```text
Type the project name to continue:
```

```text
your role is not authorized to perform this operation
```

The first one helps if I look up. The second makes me pause, although I can imagine myself copying the project name straight out of the prompt. The third gives me time to discover my mistake over a cup of coffee. Nothing was deleted.

If the cleanup tool only ever deals with staging data, I'd give it credentials that can delete staging data. I'd also try pointing it at a disposable stand-in for production and verify that the operation actually gets denied.

There is a limit to how far I can take that example. Eventually somebody will need to clean up production too.

## The right terminal, the wrong files

Suppose the job is supposed to remove temporary exports older than thirty days. Someone changes the query and accidentally selects everything older than thirty minutes.

The account is correct. The operator is authorized. The command even asks for the project name.

I'd like to see the number of matching files, their total size and the age of the newest match before the job deletes anything. For a scheduled job I'd turn the retention requirement into a separate check on the selected files. If the query and the check both use the same incorrectly converted cutoff, I've just made the same mistake twice.

I'd also put a limit on how much one run can delete. If the job normally finds a few hundred files and today it finds two million, I can afford to leave some old exports lying around while I find out why.

That last part reminds me of a loom.

## A broken thread

The idea goes back to Sakichi Toyoda's looms.

A broken thread in a power loom is not necessarily catastrophic. The real problem is that if the machine keeps running, it can continue producing defective cloth.

So Toyoda developed mechanisms that detected a broken or exhausted thread and stopped the loom. What I find interesting is that the machine did not need a person watching it continuously to notice a defect.

This is the part of **jidoka** I keep coming back to. A machine can recognize a problem and stop the work that's producing more defects.

The loom stops when the thread breaks. It does not invent a theory about why the thread broke, redesign the loom, restring itself, and continue as if nothing happened.

In software I often see the first half implemented beautifully. There's a graph, a useful alert and a link to a dashboard. Meanwhile the next batch of files is already being deleted.

> If we trust this signal enough to wake someone at 3 AM, do we trust it enough to stop making the situation worse?

For the cleanup job I'd have the worker check its cumulative count before each batch. Once it reaches the limit, it should save the run ID, the selection criteria and a sample of the matches, then stop and notify someone.

I'd want the next scheduled run to notice that pause too. A limit of a thousand files per run looks a lot less reassuring if the scheduler starts a fresh run every minute.

## What happens after it stops?

I'd be fairly happy letting the job pause itself. I'd be a lot more cautious about letting it restore files automatically.

Suppose somebody has already created a new export under the same name. Which version should a restore put there? Are there any consumers that will process the restored file a second time?

The worker can preserve enough information for someone to answer those questions. A delay between marking an export for deletion and actually removing it can also give us time to change our minds, if the storage and retention requirements allow it.

A control that makes ordinary work unnecessarily difficult can encourage people to find a way around it. That is a risk worth considering when introducing guardrails.

A fixed limit that trips every Monday morning will probably get raised until it never trips again. I'd look at a few weeks of normal runs before choosing it, including weekends and the days when a backlog gets cleared.

## Give it a bad day

I'd test this with a disposable directory and a clock I can control. Put a file on either side of the thirty-day cutoff. Add enough old files to cross the limit, then interrupt the worker halfway through a batch.

When it comes back, does it remember how many files it already removed? Can a second worker spend the same allowance? Can I tell which files were affected without trying to reconstruct a list of things that no longer exist?

One action item I have encountered in postmortems is some variation of:

> Remind engineers to check X before doing Y.

There's a place for that reminder. I'd still like to know what happens on the day someone forgets.

In this example I can give a fairly concrete answer. The staging job can't touch production. The production job checks the age of what it picked and has a limit on how much it can remove. If it stops, the next shift has something useful to inspect.

That's the sort of detail I'd like to find in the next postmortem.
