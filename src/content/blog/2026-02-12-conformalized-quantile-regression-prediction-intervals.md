---
title: "How Long Will My Job Take? A Practical Introduction to Conformalized Quantile Regression (CQR)"
date: 2026-02-12
updatedDate: 2026-12-23
description: "A small reproducible experiment on workload runtimes, standard deviation, standard error, quantile regression and conformal prediction intervals."
topic: "Engineering Notes"
keywords:
  - "conformal prediction"
  - "quantile regression"
  - "prediction intervals"
  - "uncertainty"
  - "workload runtime"
  - "machine learning"
urlSlug: "conformalized-quantile-regression"
---

Suppose someone submits a bioinformatics workflow to a cloud platform and asks how long it will take.

Our model says two hours.

That is probably useful information. But if I were the person responsible for scheduling the workflow, I would have another question. How much confidence should I have in those two hours? Does the job normally finish within a few minutes of that prediction, or could it still be running tomorrow morning?

I tried four ways to put a 90% interval around a runtime prediction. Two of them landed at 89.08% and 90.08% overall coverage. On the largest jobs, one covered less than half the observations.

Here's how I got there.

## How certain am I about the next job?

Suppose we have 1,000 independent observations from comparable jobs. Their average runtime is 120 minutes, and their sample standard deviation is 30 minutes.

The standard error of the mean is about 0.95 minutes (`30 / sqrt(1000)`). A normal approximation gives me a 95% confidence interval of roughly 118 to 122 minutes for the mean. Individual jobs still have a standard deviation of 30 minutes.

We could collect another million observations and make the standard error much smaller. That would not make the individual jobs any less variable.

It gets more interesting if I mix small and large jobs. In the synthetic workload below, a few extra minutes can matter quite a bit at one end of the graph and barely register at the other.

![Synthetic held-out workloads, with runtime dispersion increasing across input sizes and varying by workflow type.](/assets/images/cqr_runtime_distribution.png)

The figure comes from the experiment later in this post. Both axes are logarithmic because the simulated input sizes and runtimes span several orders of magnitude.

## Predicting two numbers

An ordinary squared-error regression model attempts to estimate the conditional mean of the response. Quantile regression estimates a conditional quantile instead.

For a central 90% interval we can train two models:

```text
lower(x) = estimated 5th percentile of runtime given x
upper(x) = estimated 95th percentile of runtime given x
```

Here `x` contains the features of the new job. The interval can change its width, and its upper and lower boundaries need not be symmetric around the mean prediction.

For the two-hour job, suppose the fitted models give me **90 to 150 minutes**. If the job takes 155 minutes, I'll miss by five. Before I see how long it actually takes, how much room should I allow for errors like that?

Conformalized quantile regression (CQR) uses a separate calibration set to adjust the boundaries.

```text
Training      Fit the prediction models
Calibration   Measure prediction errors and compute a correction
Test          Evaluate the completed procedure on untouched observations
```

We do not use calibration or test labels to fit the quantile models. We should also avoid selecting models or tuning their hyperparameters based on the same calibration scores that we use for the guarantee.

For each calibration job I take the larger of the two signed errors.

```text
score_i = max(lower(x_i) - y_i, y_i - upper(x_i))
```

A positive score means the true runtime is outside the interval. A negative score means it is inside, with some room to spare. Zero means it lies on a boundary.

Let's set the new job aside and take nine finished jobs for calibration. One of them also had a prediction of 90 to 150 minutes. It took 158 minutes, so its score is `max(90 - 158, 158 - 150) = 8`.

Suppose the nine scores, each computed against that job's own interval, come out like this in ascending order, in minutes.

```text
-24  -18  -13  -9  -6  -3  0  4  8
```

For `n` calibration scores and target miscoverage `alpha`, use the `k`-th smallest score, counting from one:

```text
k = ceil((n + 1) × (1 - alpha))
q_hat = kth_smallest(calibration_scores, k)
```

If `k` exceeds `n`, the finite-sample convention uses positive infinity. This matters with very small calibration sets and aggressive coverage targets. Clipping the index to the largest available score would quietly weaken the guarantee.

The calibrated prediction interval is then:

```text
[lower(x) - q_hat, upper(x) + q_hat]
```

For 90% coverage with nine calibration jobs, `k = ceil(10 × 0.9) = 9`. The ninth score is 8 minutes. Back to our two-hour job. Its interval is now **82 to 158 minutes**. If it finishes in 155 minutes, the extra eight minutes on the upper end made the difference.

I use the same correction for every new job. It can even be negative, in which case the interval shrinks.

In the larger experiment below, I got a correction of about 1.22 minutes on each side. Watch what that does to the 5 GB job in the lower panel.

![Animation showing the actual conformal correction across small workloads and a magnified comparison of the raw and corrected bounds for one 5 GB workload.](/assets/images/cqr_workload_calibration.gif)

For comparison, I also calibrated a mean model. Take the absolute error of each calibration prediction, use the same rank rule and put the resulting distance on either side of the predicted mean. That's the fixed-width split conformal baseline below.

### What is the guarantee?

If the calibration examples and the next example are exchangeable, conditional on the independently fitted model, the split conformal interval covers the next response with probability at least `1 - alpha`, marginally over the calibration data and the future example. Independent draws from the same distribution are a common sufficient condition for exchangeability.

That leaves room for some very bad predictions in a particular group. I'd want to see coverage broken down by job size before deciding whether to use these intervals.

## A small workload experiment

To make this less abstract, I generated 12,000 synthetic jobs using a fixed random seed. Each has five features known before execution:

- Input size, between 1 and 500 GB (sampled on a logarithmic scale).
- CPU count and memory allocation.
- Storage throughput, between 80 and 800 MB/s (assumed known or estimated at submission).
- Workflow type: CPU-intensive, memory-intensive, or I/O-intensive.

The simulator combines CPU work, I/O work, and a memory-pressure term. It adds multiplicative lognormal noise whose scale increases with input size, along with occasional slowdowns. These assumptions are deliberately simplistic. They create a situation in which adaptive intervals may be useful; they are not claims about real workload distributions.

The split is 7,200 training, 2,400 calibration, and 2,400 test observations. I use scikit-learn histogram gradient boosting for both the mean and quantile models, with the same training data and model settings. The test set is not used for calibration.

I compare four approaches at a nominal 90% coverage level:

| Method | How the interval is constructed |
| --- | --- |
| Gaussian | Mean prediction ± 1.645 × calibration residual SD |
| Quantile regression | Raw 5th and 95th percentile predictions |
| Split conformal | Mean prediction ± calibrated absolute residual quantile |
| CQR | Quantile regression bounds with a conformal correction |

All four are restricted to nonnegative runtimes. Thus the first and third have fixed nominal widths before clipping at zero. The two quantile models are also ordered consistently at calibration and prediction time to handle quantile crossing. If a negative correction creates an empty interval, the code conservatively replaces it with a singleton rather than reversing the endpoints.

![Comparison of fitted split conformal and CQR intervals for one fixed memory-intensive workload profile.](/assets/images/cqr_runtime_intervals.png)

In this figure, I hold the other features constant (8 CPUs, 32 GB of memory, 300 MB/s storage throughput, memory-intensive workflow) and vary only the input size. The lines are predictions from the fitted models, not additional measured jobs. The shaded areas are prediction intervals, not confidence bands for the mean.

## What the average hides

I measured how often the actual runtime fell inside the interval and how wide the interval was. The interval score also charges for misses in proportion to how far outside the interval the job landed. Lower scores are better.

```text
score = (upper - lower)
      + (2 / alpha) × max(lower - actual, 0)
      + (2 / alpha) × max(actual - upper, 0)
```

| Method | Test coverage | Mean width (min) | Mean interval score |
| --- | ---: | ---: | ---: |
| Gaussian | 96.29% | 371.22 | 679.54 |
| Quantile regression | 84.25% | 182.15 | 329.66 |
| Split conformal | 89.08% | 170.13 | 712.59 |
| CQR | 90.08% | 184.60 | 329.16 |

On average, fixed-width split conformal gave me a narrower interval than CQR. Its interval score was more than twice as high. Sorting the jobs by input size helped explain why.

![Empirical coverage of the four methods for four predefined input size groups, with a horizontal 90% target line.](/assets/images/cqr_runtime_coverage.png)

For the 891 jobs smaller than 10 GB, fixed-width split conformal covers every observation. For the 374 jobs between 200 and 500 GB, it covers only 47.59%. The CQR interval covers 95.40% and 86.36%, respectively. In the middle size groups its coverage is 89.24% and 84.75%.

![Mean prediction interval widths by input size, showing how the adaptive methods allocate more width to larger jobs.](/assets/images/cqr_runtime_width.png)

For small jobs, the average split conformal interval is about 130 minutes wide, compared with about 8 minutes for CQR. For the largest group, the average CQR interval is about 823 minutes wide, compared with 238 minutes for split conformal.

So CQR spent much more of its width on the large jobs. Even then, it missed the 90% target in several groups. The overall result of 90.08% gives very little indication of that.

![Animated sliding-window diagnostic showing measured coverage and interval width on held-out jobs ordered by input size.](/assets/images/cqr_workload_coverage.gif)

Each point uses a moving window of 288 held-out jobs sorted by input size. The windows overlap. I use them to look for patterns, with the fitted models and calibration held fixed throughout.

## When the question is really about timeouts

An interval with lower and upper bounds may be useful to communicate an expected runtime range. But if I am choosing a timeout, I am mostly concerned with the upper tail. A job finishing early is usually not a problem.

For that decision, it is more natural to construct a one-sided prediction bound. With target premature-timeout rate `alpha`, we can train an upper quantile model `upper(x)` at level `1 - alpha`, and calibrate using signed upper-tail errors:

```text
score_i = y_i - upper(x_i)
timeout(x) = upper(x) + conformal_quantile(scores, alpha)
```

This is a one-sided conformal quantile bound, not the two-sided CQR interval used above. The simpler alternative is to calibrate `y_i - mu(x_i)` around the mean model instead.

I counted a premature timeout whenever the runtime exceeded the bound. I also recorded unused allowance as `max(timeout - runtime, 0)`. A high setting may cost nothing on a platform that bills only for time used, so I'd keep this quantity separate from a cost estimate.

![Observed premature-timeout rate versus mean unused allowance for fixed and adaptive one-sided conformal bounds.](/assets/images/cqr_timeout_tradeoff.png)

| Target premature timeout rate | Method | Observed rate | Mean unused allowance (min/job) |
| ---: | --- | ---: | ---: |
| 10% | Fixed | 9.58% | 63.77 |
| 10% | Adaptive | 8.63% | 77.67 |
| 1% | Fixed | 0.71% | 570.86 |
| 1% | Adaptive | 1.21% | 216.03 |

At the 10% target, the fixed method uses less allowance, but also has more premature timeouts in this run. At the 1% target, the adaptive method uses much less allowance, but again has more premature timeouts, and its empirical rate is above the nominal target. Finite test-set coverage can vary even when a marginal guarantee applies. These are not comparisons at exactly matched observed risk.

The 1% rows make me hesitate. I'd save a lot of unused allowance with the adaptive bound. Would I accept the extra interrupted jobs? I'd want to know how much work each interruption loses and whether a job can resume.

## Trying it on real jobs

In a real platform, observations may be correlated by project, user, machine, or time. An honest evaluation would respect those dependencies, hold out relevant groups or later time periods, and investigate whether the exchangeability assumption remains plausible. I would also account for censored jobs: dropping timed-out or failed jobs from historical data can bias the runtime estimates precisely where they matter most.

In particular, if the current limit is two hours and the logs say a job was killed at two hours, I know it needed more time. I have no idea how much more. I'd sort that out before tuning either quantile model.

## Reproduce the experiment

The [complete Python script](/assets/scripts/cqr_workload_experiment.py) is available with this post. It creates the dataset, fits and calibrates the models, evaluates the held-out jobs, and generates all five static figures and both GIFs.

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install numpy==2.3.5 scikit-learn==1.8.0 matplotlib==3.10.8 pillow==12.3.0

python cqr_workload_experiment.py --out cqr-output
```

To regenerate only the static figures and metrics, add `--no-gifs`. To see how the findings vary under a different simulated sample, try `--seed 123`. Results may also vary with library versions or hardware. The published numbers come from the default seed, not an average over repeated experiments.

- [Download interval metrics (CSV)](/assets/data/cqr_workload_metrics.csv)
- [Download timeout metrics (CSV)](/assets/data/cqr_timeout_metrics.csv)

## References

- Yaniv Romano, Evan Patterson, and Emmanuel J. Candès (2019). [Conformalized Quantile Regression](https://proceedings.neurips.cc/paper/2019/hash/5103c3584b063c431bd1268e9b5e76fb-Abstract.html). NeurIPS 2019.
- Tilmann Gneiting and Adrian E. Raftery (2007). [Strictly Proper Scoring Rules, Prediction, and Estimation](https://doi.org/10.1198/016214506000001437). Journal of the American Statistical Association.
