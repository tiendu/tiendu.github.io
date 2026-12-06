---
title: "How Long Will My Job Take? A Practical Introduction to Conformalized Quantile Regression (CQR)"
date: 2026-02-12
updatedDate: 2026-12-06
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

The distinction matters when we are estimating costs, scheduling a downstream task, setting timeouts, or simply telling someone when they might expect their results.

It is tempting to reach for familiar measures of uncertainty, such as standard deviation and standard error. They are useful statistics, and there are plenty of situations where they are all we need. But they answer different questions from the one above.

This post is an attempt to understand that difference through a small experiment, and to see where conformalized quantile regression (CQR) might be useful. The experiment is synthetic. It is not a benchmark from a real platform, and I would not use these numbers to configure anyone's production infrastructure.

## What are we actually trying to estimate?

Imagine a platform where workflows can range from a few gigabytes to several hundred gigabytes. Two jobs may use the same workflow but have different CPU allocations, memory limits, or storage throughput. A larger job may encounter memory pressure, more intermediate files, or an unusually slow stage.

Here is a hypothetical example, just to illustrate the kind of question we are asking:

| Input size | Predicted runtime | Plausible runtime range |
| --- | ---: | ---: |
| 1 GB | 5 min | 4–6 min |
| 10 GB | 25 min | 18–35 min |
| 100 GB | 120 min | 60–240 min |
| 500 GB | 480 min | 180–1,200 min |

The ranges above are not measured results or calibrated intervals. Notice, however, that a single error allowance would be rather inconvenient. The small jobs might be easy to predict. The large jobs might have a much wider range of possible outcomes.

We do not just want to estimate the average runtime. We want a reasonable range for a **new, individual job**, using information we know before it starts.

## Standard deviation and standard error

Suppose we have 1,000 independent observations from comparable jobs. Their average runtime is 100 minutes, and their sample standard deviation is 30 minutes.

Standard deviation describes how much the observed runtimes vary around their mean. Standard error describes how uncertain our estimate of the mean is. For independent observations from the same population, the estimated standard error of the sample mean is:

```text
SE = SD / sqrt(n)
   = 30 / sqrt(1000)
   ≈ 0.95 minutes
```

Using a normal approximation, a 95% confidence interval for the population mean would be approximately:

```text
100 ± 1.96 × 0.95
≈ [98.1, 101.9] minutes
```

If someone saw this interval in a monitoring dashboard, they might reasonably assume the next job would finish somewhere between 98 and 102 minutes. But that is not what the interval says.

If individual runtimes were approximately normally distributed, a rough 95% prediction interval for a new observation would instead be:

```text
100 ± 1.96 × 30
≈ [41, 159] minutes
```

Here I am treating the mean and standard deviation as well estimated and neglecting their small estimation uncertainty. An exact normal-theory prediction interval with estimated parameters uses a Student's t critical value and a factor of `sqrt(1 + 1/n)`.

We could collect another million observations and make the standard error much smaller. That would not make the individual jobs any less variable.

| Quantity | Question it helps answer |
| --- | --- |
| Standard deviation | How variable are the observations? |
| Standard error | How uncertain is my estimate of a mean or another statistic? |
| Confidence interval | What range is consistent with an unknown population parameter, under the stated procedure? |
| Prediction interval | What range should contain a future observation, at the stated coverage level? |

A confidence interval is not a prediction interval. This is the first distinction I would make before introducing a different algorithm.

## What if variability depends on the job?

For a regression model, one simple approach is to measure the standard deviation of its historical residuals (actual minus predicted runtime) and use a Gaussian prediction interval around its point prediction:

```text
predicted_runtime ± 1.645 × residual_SD
```

The multiplier is for a central 90% normal interval. This approximation needs something like centered, normally distributed residuals with constant variance, and ignores parameter-estimation uncertainty.

If those assumptions are reasonable, I would be quite happy to start here. The calculation is easy, and the result is easy to explain.

But the error distribution may depend on the input. The variation may grow with file size, and a job can be much later than predicted without being able to finish equally early. This gives us heteroscedasticity (nonconstant variance) and potentially asymmetric errors.

![Synthetic held-out workloads, with runtime dispersion increasing across input sizes and varying by workflow type.](/assets/images/cqr_runtime_distribution.png)

The figure comes from the experiment later in this post. Both axes are logarithmic because the simulated input sizes and runtimes span several orders of magnitude.

There are other reasonable ways to handle this. We could use different standard deviations for different workflow types, model the conditional variance, fit a log-runtime model, or choose an appropriate parametric distribution. None of those ideas becomes obsolete just because conformal prediction exists.

What interests me about quantile regression is that it gives us a way to estimate the boundaries of a distribution directly, without first having to describe the entire distribution.

## Predict the boundaries

An ordinary squared-error regression model attempts to estimate the conditional mean of the response. Quantile regression estimates a conditional quantile instead.

For a central 90% interval we can train two models:

```text
lower(x) = estimated 5th percentile of runtime given x
upper(x) = estimated 95th percentile of runtime given x
```

Here `x` contains the features of the new job. The interval can change its width, and its upper and lower boundaries need not be symmetric around the mean prediction.

The 95th percentile, for instance, is intended to be a value that about 95% of comparable observations fall at or below. It is not a confidence interval for the mean.

There is a catch. Our models are estimates. They may be inaccurate because of limited training data, misspecification, regularization, or a failure to learn the tails. Simply asking a model for the 5th and 95th percentiles does not mean the resulting intervals will cover 90% of future observations.

This is where conformal calibration is useful.

## Calibrate using data the model has not seen

I find it helpful to separate two questions:

- What shape should an interval have for a particular input?
- How well do those intervals actually cover unseen observations?

Quantile regression is responsible for the first question. Split conformal prediction gives us a way to address the second.

We split our observations into three disjoint sets:

```text
Training      Fit the prediction models
Calibration   Measure prediction errors and compute a correction
Test          Evaluate the completed procedure on untouched observations
```

We do not use calibration or test labels to fit the quantile models. We should also avoid selecting models or tuning their hyperparameters based on the same calibration scores that we use for the guarantee.

### A fixed-width conformal baseline

Before adding quantile regression, consider a simpler model that predicts a single runtime `mu(x)`.

For every calibration observation, compute:

```text
score_i = abs(y_i - mu(x_i))
```

Find the appropriate upper order statistic of these errors, called `q_hat`, and return:

```text
[mu(x) - q_hat, mu(x) + q_hat]
```

Unlike the Gaussian interval, this method does not require normal residuals. Under exchangeability, it provides a finite-sample marginal coverage guarantee. The main limitation of this particular score is that the nominal half-width is the same for all jobs.

This is an important baseline. Conformal prediction by itself is already useful; quantile regression is not a prerequisite.

### Conformalized quantile regression

CQR starts with the estimated lower and upper quantiles. For each calibration observation, the score becomes:

```text
score_i = max(lower(x_i) - y_i, y_i - upper(x_i))
```

A positive score means the true runtime is outside the interval. A negative score means it is inside, with some room to spare. Zero means it lies on a boundary.

For a small example, imagine three raw intervals and their observed runtimes:

| Raw interval (min) | Observed runtime | Score |
| --- | ---: | ---: |
| [20, 40] | 30 | -10 |
| [20, 40] | 45 | 5 |
| [20, 40] | 18 | 2 |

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

If the raw intervals systematically under-cover, the correction may be positive and expand them. If they are too conservative, it may be negative and shrink them. The learned variation in the interval shape comes from quantile regression; the usual CQR correction is a single scalar, not a separate local correction for every job.

![Animation showing the actual conformal correction across small workloads and a magnified comparison of the raw and corrected bounds for one 5 GB workload.](/assets/images/cqr_workload_calibration.gif)

In the experiment below, the correction is about +1.22 minutes. It is applied to each boundary of the raw interval. The top panel shows how the interval changes across small workloads; the bottom panel zooms in on one 5 GB workload with the same CPU, memory, storage throughput and workflow type as the top panel. Both panels use fitted predictions and the actual calibration correction. The intermediate frames are only a visual explanation, not separate calibrated models.

### What is the guarantee?

If the calibration examples and the next example are exchangeable, conditional on the independently fitted model, the split conformal interval covers the next response with probability at least `1 - alpha`, marginally over the calibration data and the future example. Independent draws from the same distribution are a common sufficient condition for exchangeability.

This does not require the quantile regression models to be correct. Better models should, however, help produce more informative intervals.

It also does **not** mean that the interval for every specific input, every workflow, or every fixed calibration set has a 90% probability of coverage. That stronger kind of conditional guarantee is not what ordinary CQR provides.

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

### Coverage is not enough

Coverage is the fraction of test observations falling inside their predicted interval:

```text
coverage = mean(lower <= actual <= upper)
```

I could get 100% coverage by returning `[0, infinity]` for every job. That would not help much with scheduling.

So I also measure mean interval width and the interval score, which penalizes both width and observations falling outside the interval:

```text
score = (upper - lower)
      + (2 / alpha) × max(lower - actual, 0)
      + (2 / alpha) × max(actual - upper, 0)
```

Lower interval scores are better. The score penalizes missed observations in proportion to their distance from the interval, which is useful when an occasional very large error matters.

Here are the results from the default run (seed 42):

| Method | Test coverage | Mean width (min) | Mean interval score |
| --- | ---: | ---: | ---: |
| Gaussian | 96.29% | 371.22 | 679.54 |
| Quantile regression | 84.25% | 182.15 | 329.66 |
| Split conformal | 89.08% | 170.13 | 712.59 |
| CQR | 90.08% | 184.60 | 329.16 |

The Gaussian interval covers more observations than we asked for, but is very wide. Raw quantile regression misses the nominal target. Fixed-width split conformal comes reasonably close to the target and is actually narrower on average than CQR in this experiment. CQR has a much lower interval score than the fixed-width methods, but only a slightly lower score than raw quantile regression.

I would not conclude from this one run that CQR is always better. Its interesting behavior becomes clearer when we stop averaging across all jobs.

### The average hides where things go wrong

![Empirical coverage of the four methods for four predefined input size groups, with a horizontal 90% target line.](/assets/images/cqr_runtime_coverage.png)

For the 891 jobs smaller than 10 GB, fixed-width split conformal covers every observation. For the 374 jobs between 200 and 500 GB, it covers only 47.59%. The CQR interval covers 95.40% and 86.36%, respectively. In the middle size groups its coverage is 89.24% and 84.75%.

The improvement for the largest jobs is substantial in this simulated population. But CQR still under-covers several subgroups relative to the nominal 90% target. The global conformal guarantee has not failed simply because a subgroup has lower coverage.

![Mean prediction interval widths by input size, showing how the adaptive methods allocate more width to larger jobs.](/assets/images/cqr_runtime_width.png)

For small jobs, the average split conformal interval is about 130 minutes wide, compared with about 8 minutes for CQR. For the largest group, the average CQR interval is about 823 minutes wide, compared with 238 minutes for split conformal.

That is a trade-off, not free precision. We are allocating substantially more uncertainty where the data calls for it and much less where it may not be needed.

![Animated sliding-window diagnostic showing measured coverage and interval width on held-out jobs ordered by input size.](/assets/images/cqr_workload_coverage.gif)

The animation moves through overlapping windows of 288 held-out jobs, sorted by input size. Each observation uses its own predicted interval. The two lines show the empirical coverage and mean interval width of the same windows; the markers track the current window. We do not refit or recalibrate while moving through the test set.

Overlapping windows are a descriptive diagnostic, not independent measurements or proof of conditional coverage. The static subgroup plots above show the same general problem without animation.

## When the question is really about timeouts

An interval with lower and upper bounds may be useful to communicate an expected runtime range. But if I am choosing a timeout, I am mostly concerned with the upper tail. A job finishing early is usually not a problem.

For that decision, it is more natural to construct a one-sided prediction bound. With target premature-timeout rate `alpha`, we can train an upper quantile model `upper(x)` at level `1 - alpha`, and calibrate using signed upper-tail errors:

```text
score_i = y_i - upper(x_i)
timeout(x) = upper(x) + conformal_quantile(scores, alpha)
```

This is a one-sided conformal quantile bound, not the two-sided CQR interval used above. The simpler alternative is to calibrate `y_i - mu(x_i)` around the mean model instead.

In the script, I compare these two approaches for four preselected target timeout rates. A simulated premature timeout happens when `actual_runtime > timeout`. I also measure `max(timeout - actual_runtime, 0)`, the amount of unused allowance. It is a proxy for conservative scheduling, not a measure of billed compute cost: a timeout setting alone does not reserve or consume resources on many platforms.

![Observed premature-timeout rate versus mean unused allowance for fixed and adaptive one-sided conformal bounds.](/assets/images/cqr_timeout_tradeoff.png)

| Target premature timeout rate | Method | Observed rate | Mean unused allowance (min/job) |
| ---: | --- | ---: | ---: |
| 10% | Fixed | 9.58% | 63.77 |
| 10% | Adaptive | 8.63% | 77.67 |
| 1% | Fixed | 0.71% | 570.86 |
| 1% | Adaptive | 1.21% | 216.03 |

At the 10% target, the fixed method uses less allowance, but also has more premature timeouts in this run. At the 1% target, the adaptive method uses much less allowance, but again has more premature timeouts, and its empirical rate is above the nominal target. Finite test-set coverage can vary even when a marginal guarantee applies. These are not comparisons at exactly matched observed risk.

I would choose a method by considering the actual cost of a missed deadline, a retry, or wasted reserved capacity. A 10% acceptable timeout rate here is an illustration, not a recommendation for production. For a critical workflow, I would also use hard safety limits, retries, checkpoints, and failure-specific policies.

## The small piece of code that matters

The complete experiment includes the simulator, model fitting, metrics, and plot generation. The conformal order statistic itself does not need a large library:

```python
import numpy as np


def conformal_quantile(scores, alpha):
    scores = np.asarray(scores, dtype=float)
    if scores.ndim != 1 or not len(scores) or not np.isfinite(scores).all():
        raise ValueError('Expected nonempty finite one-dimensional scores')
    if not 0 < alpha < 1:
        raise ValueError('alpha must be between zero and one')
    k = int(np.ceil((len(scores) + 1) * (1 - alpha)))
    return float(np.partition(scores, k - 1)[k - 1]) if k <= len(scores) else np.inf
```

After training both quantile models and obtaining ordered predictions on calibration and new inputs, the rest is straightforward:

```python
scores = np.maximum(lower_cal - y_cal, y_cal - upper_cal)
q_hat = conformal_quantile(scores, alpha=0.10)

lower = lower_new - q_hat
upper = upper_new + q_hat
```

The full script additionally enforces nonnegative runtime bounds and handles empty intervals. The same calibration rule is used for the fixed-width and adaptive methods, so we are not comparing a calibrated model with an artificially weakened baseline.

## When would I not use this?

There is no need to introduce CQR just because a model has prediction errors. If I wanted to understand the mean runtime of a stable workload, standard error and a confidence interval might be exactly what I needed. If errors were approximately homogeneous, a simple residual-based prediction interval or split conformal method might be sufficient.

CQR also needs enough representative calibration data, and useful quantile models. When a workflow version changes, the infrastructure changes, or the mix of submitted jobs changes, historical calibration data may no longer be exchangeable with new jobs. Recalibration can help, but it does not magically repair an unrepresentative calibration set.

In a real platform, observations may be correlated by project, user, machine, or time. An honest evaluation would respect those dependencies, hold out relevant groups or later time periods, and investigate whether the exchangeability assumption remains plausible. I would also account for censored jobs: dropping timed-out or failed jobs from historical data can bias the runtime estimates precisely where they matter most.

I would start with a simpler method and monitor coverage, width, and interval scores for the workload groups that matter operationally. If adaptive bounds solve a measured problem, CQR becomes a reasonable candidate. Otherwise I would keep the simpler method.

## Which method would I start with?

I find it helpful to decide what question I am asking before deciding which statistical method to use.

| If I want to... | I would consider... |
| --- | --- |
| Describe how much observed runtimes vary | Standard deviation |
| Estimate the mean runtime of comparable jobs | Standard error and a confidence interval |
| Estimate a range for the next job | A prediction interval with appropriate assumptions |
| Learn how the range changes with the input | Quantile regression or conditional variance modeling |
| Calibrate a simple, fixed-width interval | Residual-based split conformal prediction |
| Calibrate an adaptive interval | Conformalized quantile regression |
| Choose an upper runtime allowance at a target miss rate | A one-sided conformal prediction bound |

These are starting points, not rules. For example, a well-specified log-runtime model might be adequate for asymmetric runtimes. And if I only care about timeouts, I may not need a two-sided interval at all.

I would check the assumptions, evaluate on unseen workloads, and only add complexity if it improves the decision I need to make. Calibration gives us a useful marginal guarantee under exchangeability, not a promise that a particular job will finish on time.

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

The original toy example from the earlier version of this post is still available as a [sliding-window GIF](/assets/images/cqr_local_coverage_vs_fixed.gif) and [Python script](/assets/scripts/cqr_local_coverage_vs_fixed.py). The workload experiment is separate from that example.

## References

- Yaniv Romano, Evan Patterson, and Emmanuel J. Candès (2019). [Conformalized Quantile Regression](https://proceedings.neurips.cc/paper/2019/hash/5103c3584b063c431bd1268e9b5e76fb-Abstract.html). NeurIPS 2019.
- Tilmann Gneiting and Adrian E. Raftery (2007). [Strictly Proper Scoring Rules, Prediction, and Estimation](https://doi.org/10.1198/016214506000001437). Journal of the American Statistical Association.

---

I think the important part of this experiment is not that we have a more elaborate way to draw error bars. It is that we can ask a slightly different question of our models.

Rather than asking only what is likely to happen on average, we can ask how much uncertainty is reasonable for the particular work in front of us, and check whether our answers have been reliable on data we have not seen.

Sometimes standard deviation is enough. Sometimes a fixed-width interval is enough. And sometimes, when uncertainty changes substantially across the input space, it is worth trying something adaptive.

Knowing which of those situations we are in is probably more valuable than knowing another algorithm.
