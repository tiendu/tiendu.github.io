---
title: "Let the Chunk Tell You Where It Belongs"
date: 2026-08-28
updatedDate: 2026-12-23
description: "Can the length of a temporary file tell me where its bytes belong? A small experiment with resumable downloads, padding and a deliberately broken chunk."
topic: "Engineering Notes"
keywords:
  - "file transfer"
  - "resumable downloads"
  - "checksums"
  - "recovery"
  - "reliability engineering"
  - "Python"
urlSlug: "self-identifying-file-chunks"
pinned: false
---

If I were writing a downloader, I'd put the chunk number in the filename.

```text
part-0000
part-0001
part-0002
```

There. I can lose the progress database and still know where each part belongs.

I started wondering how much I could recover if I lost the filenames as well. Suppose I have a directory full of randomly named temporary files from one interrupted download. I still know the original file size and how I split it. What can I learn just by asking the filesystem how big each part is?

With fixed-size chunks, I can probably pick out the last one. All the others look alike.

What if I made every chunk a slightly different size?

## A 35-byte download

I'll start at 12 bytes and make each successive chunk one byte shorter. Offsets start at zero.

| Chunk | Offset | Planned size | Source bytes |
| ---: | ---: | ---: | ---: |
| 0 | 0 | 12 | 12 |
| 1 | 12 | 11 | 11 |
| 2 | 23 | 10 | 10 |
| 3 | 33 | 9 | 2 |

An 11-byte file looks like chunk 1, so its first byte belongs at offset 12. A 10-byte file belongs at offset 23. I can work that out even if I never received chunk 0.

The two bytes at the end spoil the pattern. I'd store them in a nine-byte temporary file with seven zero bytes added locally. When I assemble the result, the original length tells me to keep just the first two bytes of that part.

Now imagine these are the files that survived.

```text
tmp-a91c    10 bytes
tmp-17dd     9 bytes
tmp-b011    12 bytes
```

I'm missing the 11-byte chunk. If the surviving parts check out, I only have to fetch bytes 12 through 22 again.

## Doing the arithmetic once

For a larger file I might start at 16 MiB and decrease by 256 bytes per chunk. To get the offset of chunk `i`, add up the lengths of all the preceding chunks. That's an arithmetic series.

```python
BASE = 16 * 1024 * 1024
STEP = 256

def size(i):
    return BASE - i * STEP

def offset(i):
    return i * BASE - STEP * i * (i - 1) // 2

def candidate(length, count):
    i, remainder = divmod(BASE - length, STEP)
    if length <= 0 or remainder or not 0 <= i < count:
        return None
    return i
```

Chunk 2 starts at byte 33,554,176. Calling `candidate` on its expected length gives me 2. A one-byte truncation leaves a remainder, so I can reject the file without reading it.

I picked 256 because I wanted some space between valid lengths. There's a cost to doing that. At index 65,536 the planned size reaches zero. Even before then, the smaller chunks may be inconvenient. I'd check that the file fits the chosen layout before starting the download.

## Break it by exactly 256 bytes

Take a complete chunk 0 and cut 256 bytes off the end. It now has exactly the length of chunk 1.

If the real chunk 1 happens to be there too, which one do I keep?

For this experiment I assume I still have an independent manifest with the source version, original size, layout and an ordered list of expected checksums for the stored chunks, including any padding. A checksum calculated for the first time after a crash can't tell me whether the file was damaged before I got there.

Here's the recovery scan. `checksum` reads a file in blocks using the same algorithm as the manifest.

```python
surviving = {}
for path in parts:
    i = candidate(path.stat().st_size, len(hashes))
    if i is None or i in surviving:
        continue
    if checksum(path) == hashes[i]:
        surviving[i] = path

missing = sorted(set(range(len(hashes))) - surviving.keys())
```

The shortened chunk has to match the expected contents of chunk 1 before I'll use it there. A bad candidate can turn up first without keeping the good one out.

Before fetching the missing ranges, I'd check that the remote object is still the same version. I'd assemble the verified chunks in order, trim the padding and check the finished file before deleting any parts.

## Would I use it?

Here's the objection I keep coming back to. If I already have ordered checksums, I can build a reverse lookup from checksum to chunk positions. Even with fixed-size chunks and meaningless filenames, I could read each file, calculate its checksum and look it up. Identical chunks might even fill several positions.

So what did I get for all that arithmetic?

I can make a first pass over the directory using file sizes alone. I can spot impossible lengths, group competing candidates and see which positions have no candidates at all. I still have to read the bytes to verify them.

For an ordinary download I'd keep the numbered files. What I like about the 35-byte example is that I can look at three numbers on a directory listing and point to the exact hole in the file.
