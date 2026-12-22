---
title: "A Thumbnail of a Dataset"
date: 2026-12-06
updatedDate: 2026-12-23
description: "A small experiment in reducing tabular data without losing all its peculiarities, and the trade-offs between statistical resemblance and edge-case coverage."
topic: "Engineering Notes"
keywords:
  - "data engineering"
  - "sampling"
  - "data summarization"
  - "submodular optimization"
  - "Python"
  - "software testing"
urlSlug: "a-thumbnail-of-a-dataset"
---

I was thinking about JPEG compression recently. There is something rather interesting about being able to throw away a considerable amount of information from a photograph and still recognize what I am looking at.

That made me wonder whether something similar could be done with a dataset. Not compressing the bytes with gzip, but actually throwing away observations. Could I keep a small collection of real rows that still gives me some idea of what the original data looks like, including the parts that are a little unusual?

Suppose I'm writing a parser for a large transaction export. I want a file small enough to open on my laptop. If one row in the original can break the parser, I'd quite like to bring that row along.

| Country | Amount | Status |
| --- | ---: | --- |
| US | 100 | ok |
| US | 101 | ok |
| US | 102 | ok |
| US | 103 | ok |
| VN | 100 | ok |
| US | 99,999 | ok |
| US | NULL | failed |

If I can keep only four rows, I would probably keep one of the ordinary US transactions, the transaction from Vietnam, the large amount and the missing amount. I am not preserving the relative frequencies of the original. I am deliberately keeping things that might require different behavior from my program.

I'd make a different choice if I were estimating average transaction size.

## What happens to rare events?

Consider a table of 100,000 rows, 20 of which contain an unusual condition. If I select 1,000 rows uniformly without replacement, the probability of getting at least one of those 20 rows is

```text
P(at least one) = 1 - C(99,980, 1,000) / C(100,000, 1,000)
                ≈ 18.2%
```

I'd usually miss the condition entirely. That's a perfectly reasonable outcome for a random sample and a disappointing one for a test fixture.

## How much is the second example worth?

A simple starting point would be to encode each row as a collection of features. Here is a made-up example:

```text
country       = VN
status        = failed
channel       = app
amount        = upper 1% bin
latency       = middle bin
items         = lower bin
missing       = none
country/status = VN/failed
amount/latency = upper 1% bin / middle bin
```

I left out the row ID. Giving every row credit for a value that occurs exactly once seemed a little generous.

For a feature `f` occurring in `n_f` of the `N` rows, one possible rarity score is `-log(n_f / N)`. The average of these scores gives a simple score for the row.

I can sort by that score once and take the first thousand rows. The trouble is that a thousand examples of the same rare value might keep winning.

Suppose I have already kept an example of a failed transaction from Vietnam. The next one may still be useful, particularly if it has a different amount or a different pattern of missing values. But it should probably receive less credit for the part that has already been represented.

So I tried scoring the remaining rows again after each selection.

```text
scale(f) = 1 + sqrt(original_count(f)) / 10

gain(f)  = 1 / (1 + selected_count(f) / scale(f))

score(row) = sum(gain(f) for each feature f in row)
```

Initially, every feature contributes one unit to a row's score. Once a row is selected, the counts for its features increase and their future contributions decrease. A common feature loses its contribution more slowly than a rare feature because its scale is larger.

I picked the square root and the divisor of ten for this experiment. They're knobs I can turn. I have no reason to think they're optimal.

The full script groups rows with identical feature codes and evaluates one score per group. It still selects actual rows without replacement. This avoids rescoring every individual row when many rows are indistinguishable under the chosen representation. It is still an in-memory experiment and not a particularly clever solution for a file larger than RAM.

## A small experiment

I generated 100,000 synthetic transactions with a fixed seed. The columns are `id`, `country`, `status`, `channel`, `amount`, `latency` and `items`. Amounts come from three overlapping log-normal components; latency and item count depend partly on amount. Most transactions are ordinary. The first 1,000 rows are all from the US, deliberately introducing an ordering effect.

I also injected some uncommon conditions. The table below contains their actual counts in the generated data:

| Condition | Rows |
| --- | ---: |
| Missing amount | 300 |
| Missing latency | 50 |
| Amount greater than 10,000 | 20 |
| Country IS | 20 |
| Unknown status | 10 |
| Batch transaction, failed, and latency greater than 200 ms | 20 |

The last condition is a combination of three values rather than a rare category by itself. I did not supply the condition or an anomaly label to the selection algorithm, although the selector can see the individual columns and some other pairs. This is a modest check, not a test of completely unseen data.

I compared five ways of reducing the dataset:

| Method | Selection rule |
| --- | --- |
| Head | Keep the first N rows |
| Random | Uniform sampling without replacement |
| Stratified | Sample proportionally within country/status groups, rounding to the fixed row budget |
| Rarity | Keep rows with the largest static rarity scores |
| Coverage | Greedily select rows using the changing feature score |

I tried budgets of 100, 300, 1,000 and 3,000 rows with five seeds (11, 22, 33, 44 and 55) on the same table. Head always gives the same result. Rarity and coverage use prefixes of their selection orders. I drew the stratified samples separately.

There are no observation weights and no synthetic rows in the output. I wanted the result to be a small ordinary table that could be given to an existing program without changing the program to understand weights.

## A thousand rows

![Amount versus latency in the full synthetic dataset and five 1,000-row subsets, on the same axes.](/assets/images/dataset_thumbnail_sampling.svg)

The first thing I looked for was a familiar shape in the scatter plots. Then I checked how often the unusual cases survived.

![For each reduction method and unusual condition, the fraction of five runs that retained at least one qualifying row.](/assets/images/dataset_thumbnail_rare_events.svg)

At 1,000 rows, both the rarity and coverage methods retained all six kinds of unusual observation in all five runs. Random sampling always retained a missing amount, but none of its five runs retained an amount above 10,000. This is not surprising given the probability calculation earlier. Five runs are far too few to estimate such probabilities precisely.

That seemed encouraging until I looked at the missing values.

Here are the means across the five runs for the 1,000-row budget. The missing-rate error is the mean absolute difference in missing-value proportions across the three numerical columns.

| Method | KS distance | TV distance | Correlation error | Missing-rate error | Event coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| Head | 0.0251 | 0.0807 | 0.3525 | 0.0012 | 0% |
| Random | 0.0338 | 0.0098 | 0.3532 | 0.0006 | 40% |
| Stratified | 0.0225 | 0.0053 | 0.3081 | 0.0008 | 23.3% |
| Rarity | 0.3449 | 0.2102 | 0.1763 | 0.1065 | 100% |
| Coverage | 0.1204 | 0.1828 | 0.2493 | 0.0218 | 100% |

Event coverage counts how many of the six conditions appear at least once. A single missing amount gets just as much credit as three hundred of them.

I find the missing-rate column particularly useful. The rarity sample has a mean missing-rate error of more than ten percentage points. This is a considerable change to the original table. Coverage is less extreme, but even that method has an error of over two percentage points. I would not quietly substitute either subset for the original in a report.

The other columns helped me see what I'd traded away.

![Empirical cumulative distributions of amount and latency for the original dataset and the five reduced datasets.](/assets/images/dataset_thumbnail_distributions.svg)

For each numerical column I measured the largest vertical gap between its two cumulative distributions (KS distance), then averaged across columns. For categorical columns I used total variation, half the sum of the absolute differences in category proportions, averaged across the three columns. Smaller distances mean closer agreement.

![Pearson correlation matrices for the original and reduced tables, with a common color scale from minus one to one.](/assets/images/dataset_thumbnail_correlations.svg)

In this particular dataset the extreme amounts are injected after generating item counts and latencies. They weaken the original Pearson correlations substantially. A random sample that misses those values may therefore look much more strongly correlated than the full dataset. The rarity and coverage selections also change the balance of the data, in the other direction.

I measure the average absolute change over the three distinct correlation pairs. A smaller error is preferable for this particular measure, but even a perfect match would tell me very little about nonlinear relationships or rare interactions. Notice that the scatter plots use a log amount axis, whereas these correlations use the raw values.

I had expected the dynamic score to offer an improvement over rarity alone. At this budget, both reached the same rare-event coverage. The difference is that the dynamic rule distorted the numerical distributions less. On the correlation metric, however, rarity actually performed better. There is no single winner here.

## Can I get away with a hundred?

![Trade-off curves for numerical distribution distance, categorical distance, correlation error and event coverage as the retained row fraction increases.](/assets/images/dataset_thumbnail_distortion.svg)

At a budget of just 100 rows, the coverage method already includes at least one example of all six event types in every run. Rarity averages five of the six, and random sampling averages only 10% of the event types. On the other hand, the numerical distribution distance for coverage is about 0.145, compared with about 0.082 for random. The advantage is specific to the question I am asking.

![Animation showing the original scatter plot followed by nested coverage-based subsets of 3,000, 1,000, 300 and 100 rows for seed 11.](/assets/images/dataset_thumbnail_progression.gif)

*The same actual rows are progressively removed from a nested selection, not regenerated at each frame. The axes remain fixed; marker size and opacity change to make smaller subsets visible.*

The feature score has a familiar property. Each additional example of a feature earns a little less credit. I found some useful reading on submodular selection while trying to put a name to that idea.

[Data Summarization at Scale: A Two-Stage Submodular Approach](https://proceedings.mlr.press/v80/mitrovic18a.html) (Mitrovic et al., 2018) explores submodular summarization at scale. [apricot](https://jmlr.org/papers/v21/19-467.html) (Schreiber et al., 2020) is an existing Python package for submodular subset selection. Both are worth looking at before building something more serious. And proportional stratified sampling, which I used as a baseline, already provides a useful answer when I know which groups matter.

## Where the analogy breaks

Consider two very small tables:

| A: x | A: y | B: x | B: y |
| ---: | ---: | ---: | ---: |
| 0 | 0 | 0 | 1 |
| 0 | 0 | 0 | 1 |
| 1 | 1 | 1 | 0 |
| 1 | 1 | 1 | 0 |

The individual distributions of `x` and `y` are identical in both tables. In A, their correlation is positive one; in B, negative one. Matching the marginal distributions is not enough to recognize the relationship. Matching pairwise correlations would not guarantee preservation of higher-order relationships either.

I also knew the schema when I chose the features. I injected the very conditions I later looked for, and five seeds tell me about selection on one table. I'd need other datasets and actual parser failures to find out whether a small subset catches the bugs I care about.

## Reproducing the experiment

The script generates the data, runs all five methods, writes the measurements, and creates the figures using Pandas, NumPy, SciPy, Seaborn and Matplotlib. Pillow is used for the animation. There is no external data download.

- [Python script](/assets/scripts/dataset_thumbnail.py)
- [All per-run measurements (CSV)](/assets/data/dataset_thumbnail_metrics.csv)
- [Original event counts (CSV)](/assets/data/dataset_thumbnail_event_counts.csv)

```bash
python -m venv .venv
source .venv/bin/activate
python -m pip install numpy pandas scipy matplotlib seaborn pillow
curl -fsSLO https://tiendu.github.io/assets/scripts/dataset_thumbnail.py
python dataset_thumbnail.py --out ./assets
```

I ran the experiment with Python 3.13.5, NumPy 2.3.5, Pandas 2.2.3, SciPy 1.17.0, Matplotlib 3.10.8, Seaborn 0.13.2 and Pillow 12.3.0.

The `--no-gif` option skips the animation if I only need the static figures and CSV results. The script uses fixed seeds; results can vary slightly with library versions, particularly in numerical calculations and tie breaking. The five methods operate on the same generated dataset and assert that each selection has the requested number of distinct rows.

## What I'd keep

A random sample would be my first choice for many purposes. If I know the particular edge cases I need, I can often write a few fixtures much more directly. The small experiment above is somewhere in between those two situations, where I have some data and would like to explore it without already knowing all its peculiarities.

If I handed somebody the little CSV, I'd put one sentence next to it.

> I picked these rows because I wanted to see what could happen. Please don't use them to tell me how often it happens.
