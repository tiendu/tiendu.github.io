---
title: "A Thumbnail of a Dataset"
date: 2026-12-06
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

Some details disappear. The edges may become a little less convincing. The sky still looks like the sky. Depending on what I want to do with the photograph, I might not particularly care about the missing details.

That made me wonder whether something similar could be done with a dataset. Not compressing the bytes with gzip, but actually throwing away observations. Could I keep a small collection of real rows that still gives me some idea of what the original data looks like, including the parts that are a little unusual?

I do not know how far the analogy holds. A photograph and a table are very different things. But I thought it would be interesting to try a small experiment and see where the idea breaks.

## Sometimes I just need less data

Suppose I have a large export from an application. There are hundreds of millions of transactions, and the file is far too large to carry around comfortably on my laptop. I am not trying to estimate the revenue of the business or train a model. I am trying to write a parser, test a transformation, or understand why some records behave differently from the others.

I might start with something like this:

```bash
head -n 1001 transactions.csv > small.csv
```

This is fine for a simple CSV with a header and one physical line per record. Quoted fields containing newlines are one reason to use a CSV parser instead. If I already have a DataFrame, I can also take a random sample:

```python
small = df.sample(n=1000, random_state=42)
```

Both are perfectly reasonable starting points. But the first depends on the order of the records, and the second may leave out some of the things I actually want to encounter during development.

Imagine the original dataset contains these rows:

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

Someone estimating average transaction size would have good reasons to make a different choice. That is the first complication in the experiment: the usefulness of a smaller dataset depends on why I want it.

## What happens to rare events?

Consider a table of 100,000 rows, 20 of which contain an unusual condition. If I select 1,000 rows uniformly without replacement, the probability of getting at least one of those 20 rows is

```text
P(at least one) = 1 - C(99,980, 1,000) / C(100,000, 1,000)
                ≈ 18.2%
```

This is not a defect in random sampling. It is doing exactly what I asked it to do. A rare condition remains rare in expectation. The problem is that I may only need a single example of the condition to exercise a branch of my code, and I would rather not miss it.

Of course, keeping one unusual row does not tell me how often that condition occurs. The two questions are different:

```text
How frequently does this happen?

Does my small dataset contain an example of it?
```

For the first, I would care about the sampling design and the uncertainty of my estimates. For the second, I might be willing to sacrifice some resemblance to the original frequencies in exchange for broader coverage.

## Perhaps some rows tell me more than others

I wanted to see whether I could assign a score to a row without knowing what the downstream program does.

For a categorical column, a value that occurs only ten times might be worth noticing. For a numerical column, an observation at the extreme end of the distribution might be worth keeping. Missing values might matter too, particularly if different columns become missing together.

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

These are not machine learning features in any particularly sophisticated sense. They are just descriptions of the row. I count how often each description occurs in the full dataset.

I leave the row identifier out. If every unique identifier were treated as rare information, nearly every row would become equally special. Recognizing which columns are identifiers, text, measurements or categories is itself a difficult problem in an unfamiliar dataset. Here I know the schema because I generated the data.

### A score that does not change

For a feature `f` occurring in `n_f` of the `N` rows, one possible rarity score is `-log(n_f / N)`. The average of these scores gives a simple score for the row.

In the experiment, the features are represented as integer codes in a NumPy array. Each column of that array corresponds to a family of descriptions and each code has its own frequency.

```python
rarity = -np.log(freq[features] / len(df)).mean(axis=1)
```

Here `freq` is an array of feature counts. I can sort by `rarity` and keep the first thousand rows, breaking ties randomly with a fixed seed.

The awkward part is that a row may have a high score for the same reasons as the previous hundred rows. I could end up keeping many observations of a rare kind while missing another kind entirely. A static score does not know what I have already chosen.

### A score that changes

Suppose I have already kept an example of a failed transaction from Vietnam. The next one may still be useful, particularly if it has a different amount or a different pattern of missing values. But it should probably receive less credit for the part that has already been represented.

I used the following deliberately simple rule:

```text
scale(f) = 1 + sqrt(original_count(f)) / 10

gain(f)  = 1 / (1 + selected_count(f) / scale(f))

score(row) = sum(gain(f) for each feature f in row)
```

Initially, every feature contributes one unit to a row's score. Once a row is selected, the counts for its features increase and their future contributions decrease. A common feature loses its contribution more slowly than a rare feature because its scale is larger.

The square root and the divisor of ten are choices I made for this experiment, not parameters derived from statistical theory. The rule is neither an estimator of Shannon information nor an automatic measure of business importance. It is a small heuristic for encouraging diversity without completely ignoring common observations.

The core selection loop is essentially this:

```python
count = np.zeros(len(freq), dtype=int)
scale = 1 + np.sqrt(freq) / 10
selected = []

for _ in range(budget):
    gain = 1 / (1 + count / scale)
    scores = gain[features].sum(axis=1)
    scores[selected] = -np.inf
    best = rng.choice(np.flatnonzero(scores == scores.max()))
    selected.append(best)
    count[features[best]] += 1
```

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

Every method receives the same budget of 100, 300, 1,000 or 3,000 rows. Each experiment runs across five seeds (11, 22, 33, 44 and 55), on the same generated dataset. Head is deterministic; repeating it does not produce independent observations. The coverage and rarity selections use prefixes of their respective orders for different budgets; stratified samples are drawn separately. The stratified baseline uses only one reasonable grouping, not every possible form of stratified sampling.

There are no observation weights and no synthetic rows in the output. I wanted the result to be a small ordinary table that could be given to an existing program without changing the program to understand weights.

## Looking at what remains

![Amount versus latency in the full synthetic dataset and five 1,000-row subsets, on the same axes.](/assets/images/dataset_thumbnail_sampling.svg)

All the reduced tables here have 1,000 rows, one percent of the original. The plot shows the first seed. The horizontal axis is logarithmic, and rows missing either plotted value are omitted. The full dataset has lower marker opacity to help with overplotting, so point darkness is not directly comparable across panels.

The head, random and stratified subsets look reasonably similar in the main cloud. The high-latency transactions and extreme amounts are easy to miss. The rarity method, on the other hand, pulls a lot of observations toward the edges. The coverage method brings back some of those observations while retaining more of the ordinary cloud.

What looks like a better picture depends rather a lot on what I am looking for. So I wanted to compare several properties separately instead of deciding, by eye, which one looks most like the original.

### Numerical distributions

![Empirical cumulative distributions of amount and latency for the original dataset and the five reduced datasets.](/assets/images/dataset_thumbnail_distributions.svg)

These empirical cumulative distribution functions show the fraction of nonmissing observations at or below each value. Unlike a smoothed density curve, they do not require a choice of bandwidth. Missing values are measured separately.

For each of the three numerical columns I measure the Kolmogorov-Smirnov (KS) distance between its empirical distributions in the original and reduced tables. This is the largest vertical distance between the two cumulative distribution functions. I average the distances across the columns. Smaller is better if I care about the marginal numerical distributions. I am using the statistic as a descriptive distance, not interpreting its hypothesis-test p-value, since the reduced table is selected from the full table.

For categorical columns, I use total variation (TV) distance, half the sum of absolute differences between the original and reduced category frequencies, averaged across the three columns. A value of zero means the corresponding distributions match.

The random and proportional stratified samples do much better here. It is quite easy to see why: the other two methods are intentionally pulling uncommon observations into the result. They cannot do that at no cost to the unweighted frequencies.

### Relationships between columns

![Pearson correlation matrices for the original and reduced tables, with a common color scale from minus one to one.](/assets/images/dataset_thumbnail_correlations.svg)

I also calculated Pearson correlations between amount, latency and item count, using pairwise complete observations. This is a limited view of relationships, but it catches something that a comparison of individual column distributions would miss.

In this particular dataset the extreme amounts are injected after generating item counts and latencies. They weaken the original Pearson correlations substantially. A random sample that misses those values may therefore look much more strongly correlated than the full dataset. The rarity and coverage selections also change the balance of the data, in the other direction.

I measure the average absolute change over the three distinct correlation pairs. A smaller error is preferable for this particular measure, but even a perfect match would tell me very little about nonlinear relationships or rare interactions. Notice that the scatter plots use a log amount axis, whereas these correlations use the raw values.

### Unusual observations

![For each reduction method and unusual condition, the fraction of five runs that retained at least one qualifying row.](/assets/images/dataset_thumbnail_rare_events.svg)

This figure answers a rather different question: did a condition appear at all in the reduced dataset? The cells report the fraction of five runs containing at least one qualifying row. They do not report how accurately its frequency was preserved.

At 1,000 rows, both the rarity and coverage methods retained all six kinds of unusual observation in all five runs. Random sampling always retained a missing amount, but none of its five runs retained an amount above 10,000. This is not surprising given the probability calculation earlier. Five runs are far too few to estimate such probabilities precisely.

I had expected the dynamic score to offer an improvement over rarity alone. At this budget, both reached the same rare-event coverage. The difference is that the dynamic rule distorted the numerical distributions less. On the correlation metric, however, rarity actually performed better. There is no single winner here.

### Putting the measurements together

Here are the means across the five runs for the 1,000-row budget. The missing-rate error is the mean absolute difference in missing-value proportions across the three numerical columns.

| Method | KS distance | TV distance | Correlation error | Missing-rate error | Event coverage |
| --- | ---: | ---: | ---: | ---: | ---: |
| Head | 0.0251 | 0.0807 | 0.3525 | 0.0012 | 0% |
| Random | 0.0338 | 0.0098 | 0.3532 | 0.0006 | 40% |
| Stratified | 0.0225 | 0.0053 | 0.3081 | 0.0008 | 23.3% |
| Rarity | 0.3449 | 0.2102 | 0.1763 | 0.1065 | 100% |
| Coverage | 0.1204 | 0.1828 | 0.2493 | 0.0218 | 100% |

Event coverage is the mean fraction of the six condition types present in each run. It is not the proportion of unusual rows retained. The four error columns are distances or absolute differences, for which smaller is better; event coverage is a proportion, for which larger is better under this testing objective.

I find the missing-rate column particularly useful. The rarity sample has a mean missing-rate error of more than ten percentage points. This is a considerable change to the original table. Coverage is less extreme, but even that method has an error of over two percentage points. I would not quietly substitute either subset for the original in a report.

## How much can I throw away?

![Trade-off curves for numerical distribution distance, categorical distance, correlation error and event coverage as the retained row fraction increases.](/assets/images/dataset_thumbnail_distortion.svg)

The curves use four row budgets, from 0.1% to 3% of the original. Each point is the mean across five seeds, with the observed minimum and maximum shaded. These bands are not confidence intervals, and only one synthetic dataset was used.

At a budget of just 100 rows, the coverage method already includes at least one example of all six event types in every run. Rarity averages five of the six, and random sampling averages only 10% of the event types. On the other hand, the numerical distribution distance for coverage is about 0.145, compared with about 0.082 for random. The advantage is specific to the question I am asking.

The coverage rule is not guaranteed to improve every statistical measurement as I give it more rows. It is optimizing a feature score, not those measurements. The correlation-error curve, for example, does not decrease at every step. The definition of quality is still the part I am least certain about.

![Animation showing the original scatter plot followed by nested coverage-based subsets of 3,000, 1,000, 300 and 100 rows for seed 11.](/assets/images/dataset_thumbnail_progression.gif)

*The same actual rows are progressively removed from a nested selection, not regenerated at each frame. The axes remain fixed; marker size and opacity change to make smaller subsets visible.*

In the smallest frame the shape of the original is still somewhat recognizable, and some unusually large amounts and slow transactions survive. But the picture does not show everything about the table. The categorical frequencies, missingness and other dimensions may have changed quite considerably. I would be careful about drawing a broader conclusion from the animation alone.

## Apparently, people have thought about this before

As I read more about representative subset selection, I found that many of the ideas I had been playing with already existed in more rigorous forms.

Coresets, for instance, construct small, sometimes weighted representations intended to approximate particular computations on a larger dataset. Feldman, Schmidt and Sohler's work on [constant-size coresets for k-means, PCA and projective clustering](https://doi.org/10.1137/18M1209854) is one example. The objective being approximated is important. My little subset does not carry a comparable approximation guarantee.

There is also a substantial literature on submodular selection. The diminishing gain in the feature score above is a simple instance of that idea. If `S` is the set of rows I have retained and `c_f(S)` is the count for feature `f`, the corresponding set objective is

```text
F(S) = sum over f of sum over j = 0 ... c_f(S)-1:
                         1 / (1 + j / scale(f))
```

Each successive contribution is positive but no larger than its predecessor. A row's marginal gain can therefore only stay the same or decrease as the selected set grows. This is a monotone submodular objective, for fixed feature encodings and scales, and greedy selection under a cardinality constraint has a classical approximation guarantee for maximizing that objective. It does not have the same guarantee for preserving a distribution, reproducing a bug or answering an arbitrary query.

[Data Summarization at Scale: A Two-Stage Submodular Approach](https://proceedings.mlr.press/v80/mitrovic18a.html) (Mitrovic et al., 2018) explores submodular summarization at scale. [apricot](https://jmlr.org/papers/v21/19-467.html) (Schreiber et al., 2020) is an existing Python package for submodular subset selection. Both are worth looking at before building something more serious. And proportional stratified sampling, which I used as a baseline, already provides a useful answer when I know which groups matter.

I am not trying to introduce a new mathematical technique here. What interests me is the engineering interface: whether some of these ideas could be made useful to somebody who simply wants a smaller development dataset and does not have a particular model or statistical query in mind.

## Where the analogy breaks

A photograph and a table do not have the same notion of resemblance. In a photograph, a human can often recognize the objects despite a loss of detail. With a dataset, the properties that matter depend on what somebody intends to do with it.

Consider two very small tables:

| A: x | A: y | B: x | B: y |
| ---: | ---: | ---: | ---: |
| 0 | 0 | 0 | 1 |
| 0 | 0 | 0 | 1 |
| 1 | 1 | 1 | 0 |
| 1 | 1 | 1 | 0 |

The individual distributions of `x` and `y` are identical in both tables. In A, their correlation is positive one; in B, negative one. Matching the marginal distributions is not enough to recognize the relationship. Matching pairwise correlations would not guarantee preservation of higher-order relationships either.

There are many things I have not attempted to preserve: sequence and timing, duplicate multiplicities, foreign keys between tables, arbitrary joins, very high-dimensional interactions, exact aggregates, and the behavior of any real downstream program. Selecting unusual real rows can also make sensitive records easier to identify. It is not anonymization, and I would not use this technique alone to make private data safe to share.

It might be useful to attach weights to representative observations, or to reserve some of the budget for an ordinary random sample. It might also be useful to treat the reduction as a rate-distortion problem: specify a row budget, define several distortions, and see which compromises are possible. But a weighting or quality score would have to come with a clearly stated objective. I do not have a general one, and I would not want a single number to give a false impression of certainty.

There is another practical problem. The feature encoder knows the schema, and the selection engine works in memory. I have only evaluated one deliberately constructed dataset, and the event definitions reflect things I chose to inject. Five seeds test selection variability, not variability between real datasets. A useful general tool would need automatic handling of column types, scalable selection, and experiments on more varied data and actual testing workloads. It should report what it measures and what it does not measure, rather than pretend to preserve everything.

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

## A thumbnail, nothing more

I think what I was looking for when I started this experiment was not necessarily a statistically representative sample. I wanted something small enough to carry around, quick enough to experiment with, and still containing some of the peculiarities of the original.

A random sample would be my first choice for many purposes. If I know the particular edge cases I need, I can often write a few fixtures much more directly. The small experiment above is somewhere in between those two situations, where I have some data and would like to explore it without already knowing all its peculiarities.

I do not expect a thumbnail to tell me everything about a photograph. Likewise, I would not expect a small collection of observations to answer every question about a much larger dataset.

But sometimes I just want to get a sense of what I am looking at, and perhaps encounter a few things that I would otherwise have missed.

I am still not sure whether this deserves a tool of its own. For now, it was an interesting way to spend a little time thinking about the difference between having less data and having less information.
