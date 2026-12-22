---
title: "From HELLOWORLD to Genome Search: How String Indexes Work"
date: 2026-02-07
updatedDate: 2026-12-23
description: "Follow WORLD through a small string index, see what happens when a letter is inserted, and find out why a perfect match can still be ambiguous."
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

I can find `WORLD` twice in this string.

```text
HELLOWORLDHELLOTHEREHELLOWORLD
```

The first copy starts at position 6 and the second at 26, counting from one. If you gave me a piece of paper with `WORLD` written on it and asked which copy you took it from, I'd have no idea.

I like this example because it gets me to one of the awkward parts of genome search in thirty letters. Finding every occurrence of a sequence can still leave me wondering where a particular read came from.

First, how much work does it take to find those two copies?

## How often do I have to read the reference?

For one query I'd scan the string. For a million queries against the same reference, I'd be tempted to write down a few positions as I went along.

```text
W  ->  6, 26
```

That works beautifully for `WORLD`. Try it with `L` and the list gets longer. With just four common letters in DNA, even a fairly ordinary first letter can leave me with an enormous number of places to check.

I can be a little more selective. Slide a window of three letters along the first ten characters, moving one position at a time.

```text
HELLOWORLD
HEL
 ELL
  LLO
   LOW
    OWO
     WOR
      ORL
       RLD
```

A substring of length `k` is a *k-mer*. Here `k` is 3. If I do this for the whole reference and collect the starting positions in a hash table, a few entries look like this.

| Key | Positions |
| --- | --- |
| HEL | 1, 11, 21 |
| WOR | 6, 26 |
| RLD | 8, 28 |

I can use any of the three-letter pieces of `WORLD` as a starting point, or *seed*. Let's pick the last one.

```text
position    6 7 8 9 10         26 27 28 29 30
reference   W O R L D           W  O  R  L  D
seed            R L D                 R  L  D
                ^                     ^
hit             8                    28
start       8 - 2 = 6          28 - 2 = 26
```

The seed begins two letters into the query, so I subtract two from each hit. Then I check all five letters at each candidate start.

Why bother checking? Try the same search in `WORRYWORLD` using `WOR`. The index gives me two perfectly good answers to a three-letter question. Only one survives the five-letter question.

## How much of the index can I leave out?

The first ten characters gave me eight overlapping 3-mers. A string of length `n` gives me `n - 2` positions to store this way. Repeated keys save space in the dictionary, but I still have to keep their position lists if I want every occurrence.

One option is to keep landmarks. Take three consecutive 3-mers at a time and pick the alphabetically smallest one in each window. I'll break ties by taking the leftmost occurrence.

| Window | Selected occurrence |
| --- | --- |
| HEL ELL LLO | ELL at 2 |
| ELL LLO LOW | ELL at 2 |
| LLO LOW OWO | LLO at 3 |
| LOW OWO WOR | LOW at 4 |
| OWO WOR ORL | ORL at 7 |
| WOR ORL RLD | ORL at 7 |

Six windows gave me four distinct positions. That's the idea behind a *minimizer*. The same occurrence can represent several overlapping windows.

There's a nice detail in the last row. Run the same selection rule on `WORLD` and you get exactly one window, `WOR ORL RLD`. It picks `ORL`, one character into the query. The reference picked it at 7 and 27. Subtract one and we're back at 6 and 26.

Our earlier key `RLD` didn't make the cut. If I'd continued looking it up directly, I could have missed both matches. The way I search has to change along with the way I build the index.

## What if I need every exact match?

A different way to organize the same string is to sort its suffixes. Here's a slice of the sorted list, with the original starting positions on the left.

```text
19  REHELLOWORLD
28  RLD
 8  RLDHELLOTHEREHELLOWORLD
16  THEREHELLOWORLD
```

Every suffix beginning with `RLD` sorts into the same contiguous group. A suffix array stores the starting positions in that order. I can compare against the original text as I search, without storing a separate copy of every suffix.

An FM-index uses the Burrows-Wheeler transform and character counts to find a group like this while working backwards through the query.

```text
D  ->  LD  ->  RLD  ->  ORLD  ->  WORLD
```

Each step asks which matching suffixes can be extended one character to the left. The width of the final interval gives me the number of matches. Recovering their positions takes additional work.

Sometimes I only want a shortlist of similar references. A compact sketch of selected k-mers can help with that comparison. I'd still need a positional search to tell me where `WORLD` occurs.

## What changes when a letter slips in?

Suppose the query is `WOXRLD`. Looking up the whole string gives me nothing. The two `RLD` hits are still there.

```text
reference  W O - R L D
query      W O X R L D
```

Now the seed starts three characters into the query. My little subtraction gives me 5 and 25. Both guesses are one position too far left.

I can still use those guesses to pick small regions for a more expensive comparison that allows gaps. That's a useful division of labour in genome search. Short matches suggest regions worth examining. Alignment lets me account for substitutions, insertions and deletions within those regions.

With DNA I'd also consider the reverse complement of the read. Repeated regions can give me thousands of candidates, even when finding the seed itself is cheap.

Back to the piece of paper. This time you give me one extra letter, the one immediately after `WORLD`. It's an `H`.

Only the first copy has an `H` after it. The second ends at the edge of the reference.

I had both positions all along. What I needed was a slightly longer read.
