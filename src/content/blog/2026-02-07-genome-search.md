---
title: "From HELLOWORLD to Genome Search: How String Indexes Work"
date: 2026-02-07
updatedDate: 2026-12-23
description: "An introduction to string search using small examples, from seeds and hash tables to FM-indexes, minimizers and genome search."
topic: "Engineering Notes"
keywords:
  - "bioinformatics"
  - "string search"
  - "sequence indexing"
  - "k-mers"
  - "FM-index"
  - "minimizers"
  - "sketching"
urlSlug: "genome-search"
pinned: false
---

I like to start with a reference genome small enough to fit on one line.

```text
HELLOWORLDHELLOTHEREHELLOWORLD
```

For now the alphabet is English and the query is `WORLD`. I'll count positions from 1.

A quick scan gives me 6 and 26. If that were the only search I needed, I'd be done. Now suppose I have a million different queries for the same text. How often do I want to read the whole thing?

## Repeated Search Needs an Index

An index stores extra information that helps us jump to likely matches.

For example, we could record where every `W` appears:

```text
W -> [6, 26]
```

Because `WORLD` starts with `W`, we only need to check those two positions.

On this particular string, looking up `W` works beautifully. Try looking up `L`. For DNA we have only four common letters to choose from, so even a fairly ordinary first letter can leave us with an enormous list of positions.

Take:

```text
HELLOWORLD
```

With a piece length of `3`, the overlapping substrings are:

```text
HEL
ELL
LLO
LOW
OWO
WOR
ORL
RLD
```

In bioinformatics, a substring of length `k` is called a **k-mer**. Outside bioinformatics, the same idea may be called an **n-gram**.

For our longer text, an index may contain:

```text
HEL -> [1, 11, 21]
WOR -> [6, 26]
RLD -> [8, 28]
```

For `WORLD`, I look up `WOR` and check the five characters starting at each candidate.

This gives us the common **seed-and-extend** pattern:

```text
 Find a short matching seed
             |
             v
Retrieve candidate positions
             |
             v
 Verify the full query
```

The seed does not prove that the whole query matches.

For example:

```text
WORRYWORLD
```

The seed `WOR` appears twice, but only one location contains `WORLD`.

There's a small detail hiding in this example. If I'd used `RLD` instead, the index would have returned 8 and 28. The seed starts two characters into my query, so I'd subtract two from each hit before checking the full word.

This split matters when imperfect matches are allowed:

```text
Expected: HELLOWORLD
Observed: HELLOXORLD
```

A full exact lookup would fail, but shorter seeds such as `HEL` or `RLD` may still find the correct region. A more expensive comparison can then handle the difference.

Seed length is a trade-off:

| Seed choice | Typical result |
|---|---|
| Shorter seed | More candidates, more verification, better tolerance of differences |
| Longer seed | Fewer candidates, less verification, easier to miss imperfect matches |

There is no universally correct seed length. It depends on the text, the alphabet, the query length, the amount of repetition, and the expected error rate.

## Hash Indexes: Fast but Memory-Hungry

For a fixed seed length I can use the seed as a hash key and store a list of positions as the value.

Hash-table lookup is usually very fast. The cost is memory. Storing every substring and every position may require much more space than the original text.

Implementations can encode substrings compactly, but the basic trade-off remains:

| Choice | Benefit | Cost |
|---|---|---|
| Store more index entries | Fast, direct lookup | More memory |
| Store fewer entries | Smaller index | More work during search |

Hash indexes are useful when fast lookup matters and the index fits comfortably in memory. For enormous references, more compact structures may be better.

The lookup itself can be cheap even when the rest of the search is painfully slow. A seed with a million hits still leaves me with a million positions to consider. I'd look at the lengths of those lists before spending much time tuning the hash function.

## Compact Exact Search: Suffix Arrays and FM-Indexes

A **suffix** is the part of a string beginning at a particular position.

For:

```text
HELLO
```

the suffixes are:

```text
HELLO
ELLO
LLO
LO
O
```

Sorted:

```text
ELLO
HELLO
LLO
LO
O
```

Because the suffixes are sorted, we can use binary search to find a query such as `LO`. A suffix array does not normally copy and store every suffix as a separate string.

It stores their starting positions in sorted order. That supports general substring search, but the array can still be large for enormous texts.

The **Burrows-Wheeler Transform**, or BWT, rearranges the text into a form that is often easier to compress. The transformation is reversible, so no information is lost.

An **FM-index** adds counting information around the BWT so the compressed representation can also be searched.

For `WORLD`, backward search builds the following patterns.

```text
D
LD
RLD
ORLD
WORLD
```

At each step I keep the interval of suffixes beginning with the current pattern. An empty interval lets me stop early. The width of the final interval tells me how many matches there are. Reporting their positions takes additional work.

## Store Less: Minimizers and Sketches

Sometimes even a compact exact index contains more detail than we need.

### Minimizers: keep fewer landmarks

A minimizer index stores selected k-mers instead of every k-mer.

As a toy example, take windows of three overlapping 3-mers and choose the alphabetically smallest one in each window.

```text
HEL ELL LLO  -> ELL
ELL LLO LOW  -> ELL
LLO LOW OWO  -> LLO
```

The first two windows selected the very same occurrence of `ELL`. I only need to store that position once. The query has to use the same selection rule, including how ties are handled.

Minimizers are useful when searching or aligning long sequences, where indexing every k-mer would be excessive.

### Sketches: keep only a fingerprint

Sometimes we do not need matching positions at all. We may only need to know whether two large strings are probably similar.

A **sketch** stores a small deterministic fingerprint derived from the string's k-mers.

We compare the fingerprints instead of the complete strings:

```text
Build compact fingerprints
           |
           v
  Compare them quickly
           |
           v
Run full comparison only when needed
```

Sketches are useful for fast screening, clustering, and similarity search. They are approximate and normally cannot report exact matching coordinates.

If I want to know where a read aligns, a similarity estimate alone won't tell me. If I want to shortlist a few related genomes from a large collection, that estimate might save a lot of work.

## How the Same Ideas Power Genome Search

| General string search | Genome search |
|---|---|
| Large text | Reference genome or sequence database |
| Query string | DNA, RNA, or protein sequence |
| Fixed-length substring | k-mer |
| Candidate position | Possible mapping location |
| Detailed comparison | Sequence alignment |
| Character replacement | Substitution or sequencing error |
| Missing or extra character | Deletion or insertion |

Many bioinformatics tools use some variation of:

```text
       Build an index
              |
              v
   Find candidate regions
              |
              v
Align or score those regions
```

Examples include:

| Tool | Simplified strategy |
|---|---|
| BLAST | Find short word matches, then extend them |
| BWA | Use an FM-index to find short-read candidates |
| Bowtie | Use an FM-index for compact seed search |
| minimap2 | Use minimizers as sequence landmarks |
| Kraken | Classify sequences using exact k-mer matches |
| Mash | Compare compact sequence sketches |

One reason I like the example with `RLD` is that it also shows where the arithmetic starts to break down. Suppose I insert an extra character before the seed.

```text
reference  WO-RLD
query      WOXRLD
```

Now `RLD` starts three characters into the query and two into the reference word. Subtracting the query offset puts my candidate one position too far to the left. A mapper can use nearby seed hits to suggest a region and let an alignment account for the gap.

### Reverse complements

DNA has two strands. A query may match in its original direction or as its reverse complement.

### Repetitive regions

The same seed may occur thousands of times, producing many candidate positions.

### Circular sequences

Some genomes are circular. A match may cross the arbitrary point where the sequence file begins and ends. These details make genome search harder, but they do not change the underlying strategy.

In the little example I can see both copies of `WORLD` at a glance. If a read matches both copies equally well, the index has answered the search question perfectly. I still don't know which copy the read came from.
