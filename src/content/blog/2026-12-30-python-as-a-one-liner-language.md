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

Suppose I'm looking at an access log on a Linux machine. I want to find out which clients are making the most requests. I'm going to run a command, look at the result and probably never need that exact command again.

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

I'd rather not embed a multiline program in `exec()` or invent some elaborate lambda trick just to avoid indentation. The simplest approach I've found is to stay in expression land.

## The mental model: think about the result first

This takes a bit of getting used to if I'm accustomed to procedural programming. In that style, I tend to think in terms of instructions: initialise a variable, loop over the input, check a condition, modify a variable, repeat.

For example, to count the lines containing `ERROR`:

```python
import sys

count = 0
for line in sys.stdin:
    if "ERROR" in line:
        count += 1
print(count)
```

Instead of asking how to put each of those instructions on one line, I'd take a step back. What do I actually want?

An integer: the sum of one for every matching line.

```bash
python3 -c 'import sys; print(sum(1 for line in sys.stdin if "ERROR" in line))' < app.log
```

Of course, `grep -c ERROR app.log` is shorter. The important part is that I stopped thinking about maintaining a counter. I described the value I wanted instead.

### Build a pipeline of values

I usually break the problem into these questions:

1. What kind of result do I want: a collection, a number, a boolean or perhaps the first matching item?
2. Where does the data come from?
3. What needs to be transformed or filtered?
4. How do I combine the remaining values into the result?

Here's a small example with latency values read as strings. I want the ones that are at least 100 ms.

```python
latencies = ["40", "120", "300"]

slow = []
for value in latencies:
    ms = int(value)
    if ms >= 100:
        slow.append(ms)
```

I could describe the same operation as a pipeline:

```text
strings -> convert to integers -> keep values >= 100 -> collect
```

```python
slow = [ms for ms in map(int, latencies) if ms >= 100]
# [120, 300]
```

When reading that comprehension, I start with the `for` clause, then the `if` condition, and finally the expression on the left: for each converted number, if it is at least 100, give me that number. The clauses follow much the same order as the original loop.

Now suppose I don't actually need the list. I want a count, the total latency of the slow requests, or just to know if any request was slow.

```python
sum(1 for ms in map(int, latencies) if ms >= 100)  # 2
sum(ms for ms in map(int, latencies) if ms >= 100)  # 420
any(ms >= 100 for ms in map(int, latencies))       # True
all(ms < 100 for ms in map(int, latencies))        # False
```

The input, transformation and condition hardly change. I just choose a different operation to consume the generated values. There's no intermediate list needed for any of these four results. Generators are consumed as I iterate over them, so I'd create a fresh one for each operation.

That's the point where one-liners start to feel natural. Replace the list of strings with standard input, and I already have a shell command:

```bash
python3 -c 'import sys; print(sum(1 for ms in map(int, sys.stdin) if ms >= 100))' < latencies.txt
```

### Decide what you want to produce

These are the patterns I reach for most often:

| I want... | Use |
| --- | --- |
| To transform each value | `map()` or a comprehension |
| To keep matching values | `filter()` or a comprehension with `if` |
| A collection | List, set or dictionary comprehension |
| A count or total | `sum()` with a generator expression |
| The largest or smallest value | `max()` or `min()` |
| The first match | `next()` with a filtered generator and a default |
| Whether any or all values match | `any()` or `all()` |
| Counts grouped by a key | `collections.Counter` |

A simple distinction is worth remembering: `[x for x in values if condition]` filters items out, whereas `[a if condition else b for x in values]` chooses a value for every item. The latter is a conditional expression, not a filter.

Occasionally I need a computed value both in a condition and in the result. An assignment expression (`:=`) can bind it once. I'd use it sparingly when a normal comprehension or `map()` won't express the operation as clearly.

I am not trying to turn Python into a purely functional language. Imports, ordinary assignments and a final print or write are perfectly fine. I just want the data processing to produce values, rather than simulate a series of state changes. If the task is inherently about performing a series of actions with error handling and side effects, I'd go back to procedural code.

The examples below assume Python 3.9 or newer and a Bash-like shell.

## Find the most active clients

Suppose the first field in each nonempty record of `access.log` is the client's IP address:

```text
192.0.2.10 GET /health
192.0.2.20 GET /
192.0.2.10 GET /search
192.0.2.10 GET /metrics
192.0.2.20 GET /health
```

I want the five most frequent addresses. With Unix tools:

```bash
awk 'NF {print $1}' access.log | sort | uniq -c | sort -nr | head -n 5
```

With Python:

```bash
python3 -c 'import sys; from collections import Counter; print(Counter(x.split()[0] for x in sys.stdin if x.strip()).most_common(5))' < access.log
```

```text
[('192.0.2.10', 3), ('192.0.2.20', 2)]
```

The result is formatted differently, but the counts are the same. The generator extracts the first field of each nonempty line. `Counter` takes care of counting occurrences, and `most_common(5)` gives me the five most frequent ones.

The nice thing about `Counter` is that I don't need to figure out how to do the counting each time. I can just change the values I'm feeding into it. If I need the result in JSON later, I already have a Python data structure.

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

## Calculate the size of log files

`find` is excellent for searching the filesystem. Suppose instead of listing files, I want to know how many bytes the `.log` files under the current directory add up to.

```bash
python3 -c 'from pathlib import Path; print(sum(p.stat().st_size for p in Path(".").rglob("*.log") if p.is_file()))'
```

`pathlib` gives me path objects. I can search, inspect their metadata and do arithmetic without converting the output of another program back into numbers.

This sums logical file sizes in bytes, not allocated disk space. It follows symbolic links that point to regular files and counts matching paths, not unique inodes. It assumes a readable tree that doesn't change during inspection. For disk usage, I'd still reach for `du`.

## Convert timestamps

Logs and APIs often use Unix timestamps. Given a timestamp in seconds, what time was that in UTC?

```bash
python3 -c 'import datetime as d,sys; print(d.datetime.fromtimestamp(int(sys.argv[1]), d.timezone.utc))' 1700000000
```

```text
2023-11-14 22:13:20+00:00
```

I don't need to reach for different `date` flags on Linux and macOS. The same `datetime` objects are also useful when I need to compare timestamps or calculate durations in a longer script.

## Parse a URL

Suppose I want just the hostname from an endpoint, without the scheme, port or path.

```bash
python3 -c 'import sys; from urllib.parse import urlsplit; print(urlsplit(sys.argv[1]).hostname)' https://example.com:8443/api
```

```text
example.com
```

Given a well-formed absolute URL, I can use the existing parser instead of trying to derive the right sequence of `cut` operations or write a regular expression that handles every variation. It also understands things like bracketed IPv6 addresses and query strings.

## Check IP addresses

Here's a small example where a general-purpose standard library is useful. Suppose `addresses.txt` contains one valid IPv4 or IPv6 address per line, and I'd like to print the addresses belonging to a particular subnet.

```bash
python3 -c 'import ipaddress as ip,sys; net = ip.ip_network(sys.argv[1]); sys.stdout.writelines(s + "\n" for line in sys.stdin if ip.ip_address(s := line.strip()) in net)' 10.20.30.0/24 < addresses.txt
```

There's no need to construct a regular expression for the subnet or split an address into octets. The `ipaddress` module already understands addresses and networks. Malformed input raises an error, which is what I want when inspecting an inventory that's supposed to be valid.

The assignment expression (`:=`, or the walrus operator) lets me strip each line once and use the result for both the membership check and the output.

What if I'm about to allocate a subnet and need to check whether it overlaps an existing one?

```bash
python3 -c 'import ipaddress as ip,sys; print(ip.ip_network(sys.argv[1]).overlaps(ip.ip_network(sys.argv[2])))' 10.0.0.0/16 10.0.1.0/24
```

```text
True
```

This is the sort of operation for which I would reach for Python first. There is no need to work out the binary arithmetic myself. In both examples, the networks are passed as arguments, not interpolated into the Python source.

## Validate before doing something

A shell command doesn't always need to print anything. Sometimes I just need its exit status.

For example, before starting a deployment, I'd like to check that some required environment variables are nonempty.

```bash
python3 -c 'import os,sys; sys.exit(0 if all(os.getenv(k) for k in sys.argv[1:]) else 1)' AWS_REGION ENVIRONMENT
```

This can go straight into a shell conditional or a Makefile recipe. `all()` stops as soon as it finds a false condition; `any()` stops at the first true one. Neither requires me to collect all the results first.

For a fixed pair of variables, a shell test such as `[[ -n $AWS_REGION && -n $ENVIRONMENT ]]` would be perfectly fine in Bash (with those variables defined, or nounset disabled). Python is more interesting when the validation includes structured data or more varied conditions.

## A small standard library toolbox

The more of the standard library I know, the less often I need to search for another command or reinvent an operation.

| I need to... | Module |
| --- | --- |
| Match text patterns | `re` |
| Count occurrences | `collections` |
| Calculate statistics | `statistics` |
| Inspect or manipulate files | `pathlib`, `shutil` |
| Parse structured data | `csv`, `json` |
| Parse dates and calculate durations | `datetime` |
| Compute checksums | `hashlib` |
| Encode or decode Base64 | `base64` |
| Parse URLs | `urllib.parse` |
| Work with IP addresses and subnets | `ipaddress` |
| Resolve hostnames or open connections | `socket` |
| Query a local database | `sqlite3` |
| Compress or decompress files | `gzip`, `zipfile` |

These are the same modules I'd use in a regular Python program. Some, such as `json.tool`, can even run directly with `python3 -m` without writing an expression:

```bash
python3 -m json.tool < instances.json
```

## When to stop

A few things I try to keep in mind:

- Prefer generator expressions when consuming input incrementally. `sum()` and `any()` can work without a list. `sorted()`, `json.load()` and operations such as `median()` still need to hold data in memory; even `str.join()` builds the final string.
- Use comprehensions to produce values, not to fake loops with side effects like `[print(x) for x in items]`.
- Keep the source in single quotes and pass shell values separately as arguments. Avoid constructing Python source from arbitrary input.
- When feeding Python from another command in Bash, consider `set -o pipefail` so an upstream failure isn't hidden by the final command's exit status.
- Avoid `exec()` and `eval()` just to squeeze a program onto one line.

Python has an interpreter startup cost, and specialised Unix utilities can be considerably faster or more memory-efficient for simple jobs. If all I need is to count lines, I'll use `wc -l`.

Once I start needing exception handling, nested logic, several side effects or something that other people will be maintaining, I stop trying to make it fit on one line. There is no prize for that.
