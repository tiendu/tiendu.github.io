---
title: "Where Did the Spark Job Stop?"
date: 2026-07-10
updatedDate: 2026-12-23
description: "A worked example of a Spark driver with no executors, and how to follow a job from Kubernetes submission to the final output."
topic: "Engineering Notes"
keywords:
  - "Apache Spark"
  - "Kubernetes"
  - "distributed systems"
  - "troubleshooting"
  - "observability"
urlSlug: "where-did-the-spark-job-stop"
---

The driver is running. There are no executors. Where would you look first?

I'd like to know whether Kubernetes ever received a request to create an executor Pod, and what it did with that request.

I learned to ask questions like this while troubleshooting a Spark deployment I hadn't built. I could usually find errors in several places. The difficult part was deciding which one explained why the job had stopped moving.

## Follow one job

Here's the path I use for a Spark application running in Kubernetes cluster mode. A real job can request more executors while tasks are running. I'm following the first batch to keep the diagram readable.

```mermaid
flowchart TD
    accTitle: Spark on Kubernetes startup path
    accDescr: Submission causes a driver Pod to request executors; Kubernetes schedules and starts Pods before Spark runs tasks and commits output.
    Submit["Submission"] --> Driver["Driver Pod"] --> Request["Request executor Pods"]
    Request --> Scheduler["Kubernetes scheduler"] --> Nodes["Worker nodes"]
    Nodes --> Start["Container startup"] --> Register["Executor registration"]
    Register --> Tasks["Spark stages and tasks"] --> Storage["Storage"]
    Storage --> Commit["Output commit"]
```

I try to find the last step I can prove happened. Then I look for evidence of the next one.

Take a hypothetical job submitted to the `spark` namespace. The user has been waiting ten minutes for the first task. I can see the driver in the Pod list.

```bash
NS=spark
DRIVER=example-driver

kubectl config current-context
kubectl get pods -n "$NS" -o wide
kubectl logs -n "$NS" "$DRIVER" --since=30m
kubectl get events -n "$NS" --sort-by=.metadata.creationTimestamp
```

I'd substitute the actual namespace and driver name and match the application ID and timestamps to the submission. It's surprisingly easy to spend ten minutes explaining yesterday's failed attempt.

## No executors, or no executor Pods?

Those two descriptions sound interchangeable until you have to debug them.

| What I can see | What I'd check next |
| --- | --- |
| No executor Pods in the list | Did the driver request any? Did the API accept the requests? |
| Executor Pods are Pending | Has a node been assigned? What do the Pod events say? |
| Executor Pods are Running, Spark shows none registered | Can the executors reach the driver? What do their logs say? |
| Executors registered, no tasks running | Has Spark submitted a stage? Is the driver waiting on something else? |

In this example the driver log contains a message like this, shortened to the useful part.

```text
pods is forbidden: User "system:serviceaccount:spark:example-driver"
cannot create resource "pods" in namespace "spark"
```

That gives me two pieces of evidence. The driver tried to create a Pod and the API rejected the request. There is no executor Pod for the scheduler to place. Adding a bigger worker node would leave me with exactly the same error.

## Whose permission did I check?

I might run this and get `yes`.

```bash
kubectl auth can-i create pods -n "$NS"
```

I just checked my own credentials. The error named somebody else.

```bash
kubectl get pod "$DRIVER" -n "$NS" \
    -o jsonpath='{.spec.serviceAccountName}{"\n"}'
```

Suppose that prints `example-driver`. It matches the identity in the error. If I'm allowed to impersonate that service account, I can check the specific operation.

```bash
kubectl auth can-i create pods -n "$NS" \
    --as="system:serviceaccount:$NS:example-driver"
```

If my impersonation request is denied, I still don't have an answer about the driver's access. I'd take the original error and the Pod identity to the platform owner.

I'd also check which service account the job was supposed to use. A perfectly good role binding on the intended account won't help a driver launched under a different one.

After correcting the account selection or its permissions, I'd watch the next attempt. Can I see an executor Pod for this application? Does it register? Does the first task start?

Each answer tells me how far the fix got me.

## What if the Pod already exists?

Change one detail in the example. This time the executor Pod exists and has been Pending for ten minutes.

```bash
EXECUTOR=example-exec-1
kubectl describe pod "$EXECUTOR" -n "$NS"
```

If the events show `FailedScheduling` and insufficient memory, I'd compare the Pod's requested resources with the capacity available on nodes eligible to run it. Free memory on a node excluded by the Pod's placement rules won't help.

If a node is already assigned and the container is waiting in `ImagePullBackOff`, I'd read the image pull error. Both situations can look like a Pending Pod from a distance.

Once the container starts, I want the executor's side of the conversation.

```bash
kubectl logs -n "$NS" "$EXECUTOR" --tail=200
kubectl logs -n "$NS" "$DRIVER" --tail=200
```

For repeated connection failures I'd compare the driver address and port in the executor log with the driver's actual endpoint. If it goes through a Service, I'd check the Service selector and EndpointSlices before changing a timeout.

## The last task finished an hour ago

The same approach works further down the diagram. Suppose the Spark UI shows 999 of 1,000 tasks complete. I'd compare the remaining task with its peers. Did it read a much larger partition? Is the same task being retried on different executors? Are the slow tasks concentrated on one node?

Now change the count to 1,000 of 1,000. I'd look at the driver logs around the end of the stage. There may be another stage to submit, an output commit to finish or application code still running after the Spark action returned.

Before retrying, I'd save the application ID, Pod names, timestamps, relevant events and logs. I'd also check what the previous attempt wrote. A job can leave output behind even when the person who submitted it never saw a success message.

I find it useful to write down one sentence before changing anything. For the first example, I can be quite specific.

> The driver asked Kubernetes to create an executor Pod. Kubernetes refused that request under the driver's service account.

That's quite a bit more useful to the next person than "Spark has been stuck for ten minutes."
