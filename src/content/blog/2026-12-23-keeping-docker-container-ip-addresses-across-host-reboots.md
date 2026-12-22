---
title: "Keeping Docker Container IP Addresses Across Host Reboots"
date: 2026-12-23
description: "How to choose an IP automatically, keep it across Docker host reboots and check that the right device comes back at that address."
topic: "Engineering Notes"
keywords:
  - "Docker"
  - "IPAM"
  - "container networking"
  - "SQLite"
  - "crash recovery"
urlSlug: "keeping-docker-container-ip-addresses-across-host-reboots"
pinned: false
---

Suppose I have a hundred containers on a Linux host, each emulating a network device. I've already registered all hundred IP addresses with a monitoring application. I'd like to reboot the host without having to register any of them again.

How do I get each device back at its original address?

I'd choose a free address once, when I create the device. I'd save that choice and pass it to Docker with `--ip`. When the same container starts again, Docker [reapplies the address I requested](https://docs.docker.com/reference/cli/docker/network/connect/). If the address is already taken, the container fails to start.

That last bit suits me quite well.

## When an IP address becomes an identity

Imagine two devices coming back in the opposite order. With dynamic addressing, I could end up with this.

| Address | Before reboot | After reboot |
| --- | --- | --- |
| 172.30.77.17 | edge-a | edge-b |
| 172.30.77.18 | edge-b | edge-a |

Both addresses answer. The device count is right. I could even compare the complete list of IPs before and after the reboot and find no difference.

Meanwhile, the monitoring application is adding measurements from `edge-b` to the history of `edge-a`.

If I can configure the client to follow a stable name, I'd look at DNS first. Here the client stores a literal address. I need to preserve each **device and address pair**.

## Leave room for the devices

For a fixed list of devices, I'd keep the assignments in a configuration file. The part that interests me is what happens when people can create and remove devices throughout the day. I'd like them to ask for another device without having to find a free IP themselves.

On a single Docker bridge, I'd start by splitting the address space. Here's an example using an unused private subnet.

```bash
docker network create --driver bridge \
    --subnet 172.30.77.0/24 \
    --ip-range 172.30.77.128/25 devices
```

Docker can pick addresses automatically from the upper half. I'd let my application assign addresses from `.17` through `.127`. That leaves room at the low end for the gateway and other fixed assignments.

Suppose the application picks `.17` for `edge-a`. The relevant options on the container would look like this.

```bash
docker run -d --name edge-a \
    --network devices --ip 172.30.77.17 \
    --restart unless-stopped "$DEVICE_IMAGE"
```

This assumes the monitoring client already has a path to the device network. A client on the same bridge will do for this example. Reaching a private bridge from another machine is a separate routing problem.

Now I can stop `edge-a`, start an unrelated container on the bridge and leave it running. Docker's automatic allocator won't give it `.17`. Somebody with permission to request that address explicitly still could, so I'd keep one allocator in charge of the device range.

## Choose once, remember the choice

For one host, a small SQLite table on persistent storage would do. I'd give both the device name and the address a uniqueness constraint. A stopped device keeps its row.

```text
                    Application
                         |
                    IP allocator
                    /          \
           SQLite               Docker
       edge-a owns .17       edge-a uses .17
```

If two requests arrive together, they could both see `.17` as free. I'd start a [SQLite write transaction](https://www.sqlite.org/lang_transaction.html) with `BEGIN IMMEDIATE` before looking for an address. Inside it I'd look up the device first, then choose and record a free address only if the device is new.

I'd also generate a token for this reservation. It'll come in handy in a minute.

Here's the provisioning logic in pseudocode. By the time `reserve` returns, the transaction has committed.

```python
def provision(device):
    lease, created = reserve(device)
    if not created:
        return inspect_existing(lease)

    container = create_container(
        name=device,
        ip=lease.address,
        labels={"allocation": lease.token},
    )
    return confirm(lease, container.id)
```

Only the caller that inserted the reservation gets to create the container. A second caller might find the first one still working. It can report that the device is pending and check again later.

## What happens when the host boots?

Assuming the containers, bridge and Docker state survived, the allocator has very little to do. That's the part I like.

Docker's [restart policy](https://docs.docker.com/engine/containers/start-containers-automatically/) determines which containers come back. With `unless-stopped`, a device I deliberately stopped stays down. For the ones that start, Docker already has the explicit addresses in their network configuration.

I'd test that with three devices. Leave two running, stop the third on purpose and record their container IDs and reserved addresses before rebooting. Once Docker settles, here's what I'd expect.

| Device | Reserved IP | Expected after reboot |
| --- | --- | --- |
| edge-a | 172.30.77.17 | Running at .17 |
| edge-b | 172.30.77.18 | Running at .18 |
| edge-c | 172.30.77.19 | Stopped, .19 still reserved |

I'd compare the full container IDs and inspect the actual addresses on the `devices` network. Then I'd ask each running emulator for its device ID from the client's side. Finally, I'd start `edge-c` and check that it answers at `.19`.

Deleting and recreating a container is a different operation. A replacement gets a new container ID. The application has to request the saved address again and explicitly approve the change in identity.

## What if the allocator dies halfway through?

Go back to the gap between `create_container` and `confirm`. Docker has created `edge-a`, but the process dies before it saves the container ID.

The next time I open the database, I find an address, a token and an empty ID. I'd find exactly the same row if the process had died just before calling Docker.

This is why I wrote the token down first. I can look up the container by name and compare its allocation label with the token I saved. A matching name alone could belong to an earlier use of `edge-a`.

```python
for lease in pending_reservations():
    result = inspect_device(lease.device)
    if result.unavailable:
        defer_check(lease)
    elif result.missing:
        mark_for_review(lease)
    elif matches_token_and_network_config(result, lease):
        confirm_if_still_pending(lease, result.id)
    else:
        report_conflict(lease)
```

Confirmation checks that the same token and address are still pending before writing the ID. For a running container I'd also verify its live address. If Docker is unreachable or the evidence conflicts, the reservation stays put.

I'd expect that choice to cost me a few addresses eventually. I'd keep a list of unresolved reservations and investigate them before the pool fills up.

The last question I'd ask before freeing one is easy to overlook. Has the monitoring application stopped polling it? Before releasing the address, I'd retire that target, wait for outstanding operations to finish and verify that the old container is gone.

I can remove a container in a second. The client might remember its address for years.
