---
title: "Python as a One-Liner Language"
date: 2026-12-30
description: "Using Python expressions and the standard library for everyday shell tasks, from parsing logs and CSV to inspecting infrastructure, without writing a script for every small job."
topic: "Engineering Notes"
keywords:
  - "Python"
  - "shell scripting"
  - "command line"
  - "Linux"
  - "automation"
  - "troubleshooting"
urlSlug: "python-as-a-one-liner-language"
pinned: false
---

Suppose I'm looking at some logs on a Linux machine. I want to find out which services are reporting errors and how often. I'm going to run a command, look at the result and probably never need that exact command again.

I could put together an `awk` program, pipe its output through `sort`, and be done with it. I could also write a small Python script.

But do I really need a script?

There's a third option: run Python straight from the shell. For small, disposable tasks, I find it quite useful to treat Python as another command-line language rather than something that always needs a `.py` file.

## Why Python when we already have Unix tools?

This is a fair question. We already have `grep`, `sed`, `awk`, `cut`, `sort`, `uniq`, `find` and `jq`. They are good at their jobs, and I wouldn't replace `grep` with Python just to find a line containing a word.

`awk` in particular can handle quite sophisticated processing on its own.

What interests me is the point at which the problem stops being a simple text operation. Maybe I need to parse a CSV file containing quoted fields, calculate statistics, compare some nested JSON objects or check whether a string is a valid IP address.

With Python I can work with actual numbers, dictionaries, sets, paths and other objects. I get a familiar language and a fairly substantial standard library. I can use much the same expressions on Linux and macOS, provided a suitable Python interpreter is available, without having to remember which implementation of a utility I'm dealing with.

There's also the cost of learning all those tools. `awk`, `sed` and `jq` each have their own language. Even tools like `find` have their own grammar and conventions. Knowing a little of each is useful, but becoming proficient in all of them takes time.

Depending on what I do for a living, it might actually be easier to learn one general-purpose language well and get familiar with its standard library. I can use `json` for JSON, `csv` for CSV, `pathlib` for files, `statistics` for calculations and `ipaddress` for network addresses. The APIs differ, but the underlying syntax, data types and programming model stay the same.

Better still, what I learn from a Python one-liner carries over to the scripts and applications I write. I still want to know my basic Unix tools and how to compose commands in a shell. I just don't necessarily need to master a separate tool for every kind of data I encounter.

## The indentation problem

Running Python from the shell is easy enough.

```bash
python3 -c 'print("hello")'
```

Unlike Bash, Python normally uses indentation to delimit blocks. I can put several simple statements on one line with semicolons, and a simple compound statement can sometimes fit there too, but nested loops and conditions quickly become awkward.

I'd rather not embed a multiline program in `exec()` or invent some elaborate lambda trick just to avoid indentation.

The simplest approach I've found is to stay in expression land.

Consider this ordinary Python code:

```python
import sys

count = 0
for line in sys.stdin:
    if "ERROR" in line:
        count += 1
print(count)
```

The operation is really just a sum.

```bash
python3 -c 'import sys; print(sum("ERROR" in line for line in sys.stdin))' < app.log
```

Of course, `grep -c ERROR app.log` is shorter here. The point is how naturally Python expresses the loop, the condition and the aggregation without needing an indented block.

I tend to think of these commands as small data pipelines:

```text
read -> filter -> transform -> aggregate -> output
```

The import and assignment statements are fine. It's the processing in between that I'd try to keep expression-oriented. The examples below assume Python 3.9 or newer and a Bash-like shell.

## Count errors by service

Suppose `app.log` consists of whitespace-separated records like these:

```text
2026-12-30T10:00:00 INFO api started
2026-12-30T10:00:01 ERROR worker timeout
2026-12-30T10:00:02 ERROR api unavailable
2026-12-30T10:00:03 ERROR worker timeout
```

An `awk` solution is straightforward:

```bash
awk 'NF >= 3 && $2 == "ERROR" {n[$3]++} END {for (s in n) print s, n[s]}' app.log | sort
```

With Python:

```bash
python3 -c 'import sys; from collections import Counter; n = Counter(p[2] for line in sys.stdin if len(p := line.split()) >= 3 and p[1] == "ERROR"); sys.stdout.writelines(f"{s} {c}\n" for s,c in sorted(n.items()))' < app.log
```

Both produce:

```text
api 1
worker 2
```

The assignment expression (`:=`, or the walrus operator) lets me split a line once, check that it has enough fields and then access those fields. `Counter` consumes the generator and takes care of the counting.

I wouldn't argue that this is shorter than `awk`. But I can now reuse the same counter to ask for the five most common errors, turn it into JSON or combine it with other Python data.

## Calculate statistics from CSV

Suppose I have a file called `metrics.csv`:

```csv
service,request,latency_ms
api,"GET /search?q=a,b",120
worker,"process batch",300
api,"GET /health",40
```

What's the mean latency of the API requests?

```bash
python3 -c 'import csv,sys,statistics; print(statistics.fmean(float(r["latency_ms"]) for r in csv.DictReader(sys.stdin) if r["service"] == "api"))' < metrics.csv
```

```text
80.0
```

This is where I find Python particularly useful. The CSV parser understands that the comma inside the quoted request is part of the field. A plain `cut -d,` or `awk -F,` would treat it as another separator.

For a simpler stream containing only one number per line, I don't even need a comprehension. `map()` will do:

```bash
python3 -c 'import sys,statistics; print(statistics.fmean(map(float, sys.stdin)))' < latencies.txt
```

Replace `fmean` with `median` when that is the statistic I want. Both examples assume there is at least one matching numeric value; the command fails for empty input rather than inventing a number.

## Inspect infrastructure from JSON

I often need to pull a small piece of information out of a larger command's output. Say I have an EC2 inventory saved as JSON:

```bash
aws ec2 describe-instances --output json > instances.json
```

Which instances are running?

With `jq`:

```bash
jq -r '.Reservations[].Instances[] | select(.State.Name == "running") | .InstanceId' instances.json
```

I like this use of `jq`. With Python, the equivalent is:

```bash
python3 -c 'import json,sys; sys.stdout.writelines(i["InstanceId"] + "\n" for r in json.load(sys.stdin)["Reservations"] for i in r["Instances"] if i["State"]["Name"] == "running")' < instances.json
```

The two `for` clauses in the generator follow the two levels of nesting in the document.

I'd probably still use `jq` for this particular query. However, if I also need to compare yesterday and today's inventories using sets, make decisions based on IP addresses or combine the data with a local CSV file, it becomes quite convenient to be in Python already.

## Find the largest files

`find` is good at searching the filesystem. For example, to find regular files larger than 100 MiB:

```bash
find . -type f -size +104857600c -print
```

But what if I want the five largest files, with their sizes in MiB, rather than files above a fixed threshold?

```bash
python3 -c 'from pathlib import Path; from heapq import nlargest; import sys; top = nlargest(5, ((p.stat().st_size, str(p)) for p in Path(".").rglob("*") if not p.is_symlink() and p.is_file())); sys.stdout.writelines(f"{n/1024**2:.1f} MiB\t{p}\n" for n,p in top)'
```

`pathlib` gives me path objects rather than just strings. I deliberately skip symbolic links and use logical file size, not allocated disk space. `nlargest` keeps the five largest entries without sorting the entire collection.

This is an inspection command for a readable tree, not a production filesystem scanner. Files can disappear while the command runs, permissions can get in the way, and filenames containing newlines make the output ambiguous. If any of those matter, I'd write a proper script.

## Check IP addresses

Here's a small example where a general-purpose standard library is useful. Suppose `addresses.txt` contains one valid IPv4 or IPv6 address per line, and I'd like to print the addresses belonging to a particular subnet.

```bash
python3 -c 'import ipaddress as ip,sys; net = ip.ip_network(sys.argv[1]); sys.stdout.writelines(s + "\n" for line in sys.stdin if ip.ip_address(s := line.strip()) in net)' 10.20.30.0/24 < addresses.txt
```

There's no need to construct a regular expression for the subnet or split an address into octets. The `ipaddress` module already understands addresses and networks. Malformed input raises an error, which is what I want when inspecting an inventory that's supposed to be valid.

Also notice how the subnet is passed as a command-line argument rather than interpolated into the Python source.

## Validate before doing something

A shell command doesn't always need to print anything. Sometimes I just need its exit status.

For example, before starting a deployment, I'd like to check that some required environment variables are nonempty.

```bash
python3 -c 'import os,sys; sys.exit(0 if all(os.getenv(k) for k in sys.argv[1:]) else 1)' AWS_REGION ENVIRONMENT
```

This can go straight into a shell conditional or a Makefile recipe. `all()` stops as soon as it finds a false condition; `any()` stops at the first true one. Neither requires me to collect all the results first.

For a fixed pair of variables, a shell test such as `[[ -n $AWS_REGION && -n $ENVIRONMENT ]]` would be perfectly fine in Bash (with those variables defined, or nounset disabled). Python is more interesting when the validation includes structured data or more varied conditions.

## When to stop

A few things I try to keep in mind:

- Prefer generator expressions when consuming input incrementally. `sum()` and `any()` can work without a list. `sorted()`, `json.load()` and operations such as `median()` still need to hold data in memory; even `str.join()` builds the final string.
- Use comprehensions to produce values, not to fake loops with side effects like `[print(x) for x in items]`.
- Keep the source in single quotes and pass shell values separately as arguments. Avoid constructing Python source from arbitrary input.
- When feeding Python from another command in Bash, consider `set -o pipefail` so an upstream failure isn't hidden by the final command's exit status.
- Avoid `exec()` and `eval()` just to squeeze a program onto one line.

Python has an interpreter startup cost, and specialised Unix utilities can be considerably faster or more memory-efficient for simple jobs. If all I need is to count lines, I'll use `wc -l`.

Once I start needing exception handling, nested logic, several side effects or something that other people will be maintaining, I stop trying to make it fit on one line. There is no prize for that.
