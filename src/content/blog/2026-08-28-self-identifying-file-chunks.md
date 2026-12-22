---
title: "Let the Chunk Tell You Where It Belongs"
date: 2026-08-28
updatedDate: 2026-12-23
description: "An experiment in encoding a chunk position in its size so downloaded bytes can remain useful when transfer bookkeeping is lost."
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

I was thinking about resumable downloads again. Suppose I am downloading a 200 GB file in parallel. A bunch of chunks finish.

Then the process dies. Worse, the little SQLite database tracking progress is gone too.

But the downloaded bytes are still sitting there as temporary files.

Something like:

```text
tmp-a91c
tmp-17dd
tmp-88fa
tmp-b011
...
```

Now I have an annoying question:

> Which chunk is which?

A normal downloader might have kept that answer somewhere else:

```text
tmp-a91c
    -> chunk 83
    -> offset 5326766080
    -> complete
```

If the bookkeeping disappears, perfectly good downloaded bytes can become difficult to recover. I wanted to explore whether the chunks could retain enough information to reconstruct their positions without the progress database.

## Let the chunk tell me

Imagine one document split into stacks of paper:

```text
12 pages
11 pages
10 pages
9 pages
...
```

Now throw the stacks on the floor:

```text
10
12
9
11
```

I still know the order:

```text
12 -> 11 -> 10 -> 9
```

No labels. The stack height tells me where it belongs. For a download, page count becomes chunk size.

## Give each chunk a different size

Suppose my chunks are around 16 MiB.

```python
BASE_SIZE = 16 * 1024 * 1024
STEP = 256


def chunk_size(index: int) -> int:
    return BASE_SIZE - index * STEP
```

That gives me:

```text
chunk 0 = 16,777,216 bytes
chunk 1 = 16,776,960 bytes
chunk 2 = 16,776,704 bytes
chunk 3 = 16,776,448 bytes
```

The difference is tiny compared with the chunk itself.

But each valid size maps to one chunk index.

```python
def chunk_index(size: int) -> int:
    delta = BASE_SIZE - size

    if delta < 0 or delta % STEP != 0:
        raise ValueError("invalid chunk size")

    return delta // STEP
```

The result is a candidate index. I'll still check that it falls inside this particular download and that the bytes are the ones I expected.

There's a limit to this trick. With these constants the size reaches zero at index 65,536. I'd check the total capacity before starting a transfer, and change the layout well before the chunks got inconveniently small.

### Finding the offset

Back to the paper stacks.

The 10-page stack starts after:

```text
12 + 11 = 23 pages
```

The 9-page stack starts after:

```text
12 + 11 + 10 = 33 pages
```

I do not need to write an offset on every stack. I can derive it from the sequence.

For the byte version:

```python
def chunk_offset(index: int) -> int:
    return (
        index * BASE_SIZE
        - STEP * index * (index - 1) // 2
    )
```

For example, chunk 2 starts after the first two chunks, at byte offset 33,554,176. If I lose the progress database, the length of that third file gives me both its index and its starting offset.

## The tail breaks the pattern

The final chunk is the awkward one. Suppose my paper document has 35 real pages.

The stack sequence is:

```text
12
11
10
9
...
```

Add them:

```text
12             = 12
12 + 11        = 23
12 + 11 + 10   = 33
```

There are two pages left.

If I store the final stack naturally, I get:

```text
12
11
10
2
```

Now the last stack has lost its identity. It no longer looks like the fourth stack in the sequence.

I can keep the nine-page stack by adding seven blank pages. I only need the first two when I put the document back together.

For a download I'd fill the unused end of the temporary file with zeros locally. The source only has to send the real bytes.

```python
position = chunk_offset(index)
real_size = min(chunk_size(index), original_size - position)
```

I'd check that the transfer delivered exactly `real_size` bytes before adding any padding. Otherwise I could very efficiently turn an interrupted download into a file of the expected size.

#### Leave some space between valid sizes

I would not make chunk sizes differ by one byte.

This looks neat:

```text
16,777,216
16,777,215
16,777,214
16,777,213
```

but losing one byte could make one valid chunk look like the next valid chunk.

I prefer some distance:

```text
16,777,216
16,776,960
16,776,704
16,776,448
```

Now most small truncations land on an invalid size.

Losing exactly 256 bytes is a different story. Chunk 0 now has precisely the size I assigned to chunk 1. Worse, if the real chunk 1 survives, I have two candidates for the same position.

This is where I'd stop trusting the length.

## Which files can I keep?

I'd keep a small manifest separate from the disposable progress database. It identifies the source version and records the original length, chunk layout and expected checksum of each stored chunk, including any padding.

If I generate those checksums as I download, I have to preserve them too. A checksum calculated for the first time after the crash can't tell me whether the file was damaged before I got there.

Here's the scan, assuming `hashes` is an ordered list from that manifest and `checksum` reads a file in blocks.

```python
surviving = {}

for path in parts:
    size = path.stat().st_size
    if size <= 0:
        continue
    try:
        index = chunk_index(size)
    except ValueError:
        continue
    if index >= len(hashes) or index in surviving:
        continue
    if checksum(path) == hashes[index]:
        surviving[index] = path

missing = sorted(set(range(len(hashes))) - surviving.keys())
```

A bad candidate no longer displaces a good one. I can fetch the missing ranges as long as the remote object is still the version I started with. If it has changed, I'd start a fresh transfer.

```mermaid
flowchart TD
    accTitle: Recover a transfer from surviving temporary chunks
    accDescr: If progress metadata is lost after a crash, surviving chunks can be inspected and mapped back to their positions before resuming missing data.
    Start["Download starts"] --> Chunks["Temporary chunks accumulate"]
    Chunks --> Crash["Process crashes"] --> Scan["Scan surviving chunks"]
    Scan --> Index["Size to index to byte offset"]
    Index --> Resume["Resume missing ranges"] --> Assemble["Assemble file"]
    Assemble --> Cleanup["Delete temporary chunks"]
```

## Putting the file back together

For a single writer I can walk the chunks in order and copy just the useful bytes from each one. This version assumes the files have already passed the scan and stay unchanged during assembly.

```python
with open("output.partial", "xb") as out:
    for index in range(len(hashes)):
        left = min(chunk_size(index), original_size - out.tell())
        with surviving[index].open("rb") as part:
            while left > 0:
                block = part.read(min(left, 1024 * 1024))
                if not block:
                    raise EOFError("short chunk")
                out.write(block)
                left -= len(block)
    if out.tell() != original_size:
        raise ValueError("unexpected output length")
```

I'd verify the assembled file against an independent whole-file checksum when available, then publish it and remove the temporary chunks. If assembly fails, I can discard the partial output and keep the verified parts.

Would I use this for an ordinary downloader? Usually I'd put the index in the filename. That takes a few characters, works with fixed-size ranges and makes it quite obvious which part I'm looking at.

The case I find interesting is the one I started with. All the filenames are meaningless, my progress database is gone, and I still have a directory full of perfectly good bytes.

I have been calling these self-identifying chunks. I do not know if that is the right name.

But I like resumable transfers that can survive losing some bookkeeping without throwing away perfectly good data.
