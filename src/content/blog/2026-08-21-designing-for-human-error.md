---
title: "Designing for Human Error"
date: 2026-08-21
updatedDate: 2026-12-02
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

We write things like:

> Make sure you are in the correct AWS account before running this.

> Do not run this command against production.

> Check disk space before starting the job.

> Remember to roll back if the error rate rises.

> Be careful when changing this value.

None of those instructions are necessarily wrong.

Each instruction relies on someone remembering and following it. I have made enough mistakes myself to appreciate how difficult it can be to do that consistently.

We get tired. We get interrupted. We copy the wrong command. We have two terminals open. We misunderstand what a script does. We do something safely a hundred times and become less careful on the hundred-and-first.

Where the consequences of a mistake are serious, I like to look for ways to reduce the system’s reliance on perfect attention.

## Poka-yoke: make the mistake hard to make

There is a Japanese manufacturing term for this: **poka-yoke**. It is usually translated as mistake-proofing or error-proofing.

The idea is not that people should never make mistakes. It is almost the opposite.

Assume that ordinary mistakes will happen, then change the tool or process so that the mistake cannot easily become a defect or an accident.

A connector that only fits in the correct orientation is poka-yoke. A machine that will not start while its guard is open is poka-yoke.

The two-hand control on a press is poka-yoke. What I like about the idea is that it moves the question away from the person.

Instead of asking:

> Why wasn't the operator more careful?

you ask:

> Why did the machine allow this action in the first place?

That question translates very well to software and infrastructure. Suppose I have a staging workload and a production database.

Documentation is one possible control:

```text
staging service
      |
      |  "Do not use the production credentials"
      v
production database
```

If staging has no legitimate reason to access production, another option is to make that path invalid:

```text
staging workload
      |
      v
staging identity
      |
      v
staging database


production workload
      |
      v
production identity
      |
      v
production database
```

Now a typo in an environment variable is not enough to cross the boundary. The staging identity simply cannot authenticate to production.

That is much closer to poka-yoke.

I find similar opportunities in infrastructure, APIs, deployment tooling, user interfaces, batch systems and data pipelines.

For example, the role used for ordinary application deployment may not need permission to delete a production bucket. A routine Terraform workflow may also be safer if it cannot destroy the state backend it depends on.

Validating configuration before deployment can help catch errors early. A migration tool could also flag potentially destructive operations for separate review.

A job with a known 2 TB scratch-space requirement could check the available capacity rather than relying on someone to notice that a worker has only 200 GB free.

There are many ways to implement these controls: IAM, admission policies, schemas, preflight checks, type systems, resource quotas, protected environments, branch rules, lifecycle settings, separate credentials, separate accounts.

The specific mechanism is less interesting to me than the question behind it:

> Can I remove this mistake from the normal operating path?

When practical, removing the unsafe path provides a stronger control than a warning alone.

## Warnings and other controls

This does not mean warnings are useless. A production shell with a giant red prompt is better than one that looks exactly like staging.

A confirmation before deleting something important is better than no confirmation. A runbook that tells you what to check is better than tribal knowledge.

These controls address different degrees of risk:

This:

```text
WARNING: PRODUCTION
```

still allows the command.

This:

```text
Type the project name to continue:
```

makes accidental confirmation a little harder.

This:

```text
your role is not authorized to perform this operation
```

changes the class of failure completely. The closer I can get to the last one for dangerous operations, the happier I am.

One action item I have encountered in postmortems is some variation of:

> Remind engineers to check X before doing Y.

Sometimes that is all we can reasonably do.

When I see a reminder like this, I try to ask whether software could reliably check the same precondition. Sometimes a reminder is still the most practical option.

If a value has a safe range, why can the API accept values outside it?

If an environment should never talk to another environment, why does the network path exist?

If a destructive command is almost never needed, why does the everyday role have permission to run it?

My aim is to leave more attention available for situations where human judgment is genuinely needed.

## Jidoka: stop when something goes wrong

Poka-yoke mostly makes me think about preventing bad actions from entering the system. **Jidoka** makes me think about what happens after something has already started going wrong.

The idea goes back to Sakichi Toyoda's looms.

A broken thread in a power loom is not necessarily catastrophic. The real problem is that if the machine keeps running, it can continue producing defective cloth.

So Toyoda developed mechanisms that detected a broken or exhausted thread and stopped the loom. What I find interesting is that the machine did not need a person watching it continuously to notice a defect.

The machine could detect an abnormal condition and stop itself. That became part of what Toyota calls jidoka: build the ability to detect abnormality and stop into the process itself.

I see a parallel with some modern software systems. Consider a deployment.

```text
deploy version 2
       |
       v
send 5% traffic
       |
       v
error rate rises sharply
       |
       v
???
```

What happens at `???`?

In a lot of systems:

```text
alert fires
       |
       v
PagerDuty wakes someone up
       |
       v
engineer opens laptop
       |
       v
engineer checks dashboard
       |
       v
engineer stops rollout
```

That is certainly better than not noticing.

But there is something strange about it. The system already knew enough to page the engineer. It knew the deployment changed.

It knew the error rate moved outside an acceptable range. It knew the rollout was still progressing.

And yet it kept going while waiting for a human to tell it to stop.

A more jidoka-like deployment looks like this:

```text
deploy version 2
       |
       v
send 5% traffic
       |
       v
error rate rises sharply
       |
       v
HALT ROLLOUT
       |
       v
preserve the healthy version
       |
       v
engineer investigates
```

Where the signals are reliable enough, the system can contain the problem while someone investigates what happened. I find this division of work useful.

## Detection is not containment

This is the part I find especially useful in software systems. Metrics, logs, traces, dashboards and alerts help us understand what is happening.

But observability tells me what the system is doing. It does not automatically make the system safe.

If I have a perfect alert telling me:

```text
THIS DEPLOYMENT IS DESTROYING AVAILABILITY
```

while the deployment controller keeps rolling from 20% to 40% to 80%, I have built a very good warning system around a machine that is still hurting itself.

The next question should be:

> If we trust this signal enough to wake someone at 3 AM, do we trust it enough to stop making the situation worse?

Sometimes the answer is no. That is fine.

Automatic action has its own failure modes. A noisy metric can create false positives. An automatic rollback can be more dangerous than stopping in place, especially after a stateful migration. A circuit breaker can turn a partial failure into a complete one if the threshold is wrong.

What I take from this is the value of considering containment alongside detection, without assuming every response can or should be automated.

Maybe the safe action is not rollback.

Maybe it is:

```text
stop rollout
hold current traffic split
page the owner
```

Maybe a worker repeatedly failing the same queue item should quarantine that item instead of retrying it forever.

Maybe a service whose downstream dependency is failing should shed optional work instead of allowing every request to pile up until the whole process dies.

Maybe a log writer approaching a hard disk limit should rotate or throttle before it consumes the filesystem needed by the application.

Maybe a batch scheduler should refuse to launch more work when the queue is already beyond the recovery capacity of the workers.

These are all slightly different mechanisms.

To me they share the same idea:

> Once the system can recognize an unsafe condition, give it a safe way to stop propagating the damage.

That is the kind of thinking jidoka encourages.

## Stopping is not the same as self-healing

There is another distinction I find important: detecting a failure and attempting to recover from it are separate decisions. Restarting a service, replacing a node, rolling back a deployment or deleting files may help, but the same action can also destroy evidence or restart the same failure. Jidoka does not necessarily imply automatic repair.

The loom stops when the thread breaks. It does not invent a theory about why the thread broke, redesign the loom, restring itself, and continue as if nothing happened.

It exposes the abnormality and prevents more bad output. That is a useful model for production too.

For some failures, the safest automation is surprisingly boring:

```text
detect
  |
  v
stop
  |
  v
preserve state
  |
  v
tell a human exactly what happened
```

I like that much more than automation that repeatedly "heals" a service while hiding the fact that it has crashed twelve times in an hour.

Recovery matters. So does making the failure visible enough that somebody can remove the cause.

## Making guardrails practical

A control that makes ordinary work unnecessarily difficult can encourage people to find a way around it. That is a risk worth considering when introducing guardrails.

If every harmless production query requires six approvals, someone will build a shortcut. If a deployment policy blocks valid releases every other day, people will look for a way around it.

If an alert frequently stops a healthy rollout because of noisy metrics, the team may stop trusting it.

Manufacturing has exactly the same problem. A badly designed poka-yoke that constantly interrupts correct work becomes an obstacle instead of a safeguard.

I prefer controls that address a specific risk while making the legitimate workflow as straightforward as possible.

```text
safe thing       -> easy
unsafe thing     -> impossible or deliberately difficult
abnormal thing   -> visible and contained
```

That is a much better target than:

```text
everything -> approval ticket
```

I try to consider whether a control reduces the burden of remembering things or simply moves that burden elsewhere.

## Looking beyond the immediate error

This has also changed how I think about failures and incidents. Suppose someone runs a cleanup job against the wrong project and deletes data.

The immediate explanation might be:

> The engineer selected production by mistake.

True.

But that is only the last event in the chain.

I would want to know:

Why could the cleanup role delete production data?

Why did staging and production look identical from the tool?

Why was the target chosen through a free-form string?

Why was there no dry-run?

Why was there no deletion delay?

Why was there no recoverable state between "exists" and "gone"?

Why did one mistake become irreversible?

Those questions can help identify changes that would reduce the chance or impact of a similar mistake.

Likewise, if a deployment takes production down, I care about the bad release, but I also care about why the blast radius reached 100%.

If a worker fills a disk, I care about the bug, but I also care about why one process was allowed to consume storage needed by everything else.

If a retry loop melts a dependency, I care about the original error, but I also care about why retries had no budget, no backoff, and no circuit breaker.

I try to look for points where the system might have limited the impact of the mistake, even if it could not prevent it.

## Leaving room for ordinary mistakes

None of this removes people from engineering or operations. Quite the opposite.

I want engineers spending their attention on the things humans are good at: understanding ambiguous failures, making trade-offs, correlating weak signals, deciding what changed, and improving the design afterward.

I do not want them spending that attention remembering that command number 47 in a runbook must never be executed from one particular terminal.

## Test the failure boundary

A guardrail is only useful if it still works when something goes wrong. Start with a real user journey, such as uploading a file, queuing a job, running a worker and publishing a result. At each important boundary, ask what happens if the next operation fails.

Kill the worker halfway through a test job. Does a partial output become visible as a successful result? Can a retry duplicate work? Can another worker recover the job? Can a user see that it failed, and can an operator determine where it failed? Exercise those cases in a controlled test environment, not on live user data.

When a production failure teaches us something reproducible, turn it into a regression test where practical. The test becomes part of the system's memory. It should protect the failure behavior we care about rather than merely improve a coverage number.

## Prevent, contain, then learn

The rough model I have in my head now is:

```text
Poka-yoke
    |
    |  prevent bad states where practical
    v

normal operation
    |
    |  something still goes wrong
    v

Jidoka
    |
    |  detect abnormality and contain it
    v

human investigation
    |
    |  understand the cause
    v

change the system
```

That last step matters. Otherwise we just get better at responding to the same incident.

I started reading about poka-yoke and jidoka because of machines, not software. Both give me useful questions to bring back to my own work: can this mistake be made less likely, and can its effects be contained if it happens?

Not every failure warrants another guardrail. Controls have costs, and some situations are better left to human judgment. But when a failure is predictable and its consequences are serious, I like to consider whether a small design change would help more than another reminder.
