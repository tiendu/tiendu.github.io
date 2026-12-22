---
title: "When an IP Address Becomes an Identity"
date: 2026-12-23
description: "A small Python and SQLite experiment in reserving Docker IPs and recovering when the allocator crashes halfway through a launch."
topic: "Engineering Notes"
keywords:
  - "Docker"
  - "IPAM"
  - "SQLite"
  - "Python"
  - "crash recovery"
urlSlug: "when-an-ip-address-becomes-an-identity"
pinned: false
---

There are two lines of code I'd like to put next to each other.

```python
container_id = start_container(device, ip)
save_container_id(device, container_id)
```

What happens if the process dies between them?

Docker has a running container. My database has no record of its ID. A client may already be talking to it.

I could run the first line again and see what happens. I'd prefer to find out what happened the first time.

## Why keep the IP?

One use for containers is to emulate network devices. A monitoring application might already have a few hundred targets registered by IP address. Each target has its own configuration and history.

If a device disappears after a host restart, somebody will probably notice. If a different device answers at the old address, the graphs might look perfectly healthy.

For services I control, I'd usually start with DNS. Here I want to leave the client alone. It will keep asking for the same address, so I'd like the same logical device to answer there.

Docker already lets me request an address with `--ip`. On restart, Docker tries to apply that explicit address again. If it's unavailable, startup fails. I can also [keep those addresses out of the automatic pool](https://docs.docker.com/reference/cli/docker/network/connect/) by setting `--ip-range`.

That takes care of a good part of the problem. I still need to decide which address to request when somebody adds a device, and how long to keep it.

## Give the reservation a name

I put together a [small Python script](/assets/scripts/ip_lab.py) for a single Docker host. It uses one SQLite file and a pool of addresses from `.17` through `.127`. Every process uses the same file.

```sql
CREATE TABLE leases (
    device TEXT PRIMARY KEY NOT NULL,
    ip TEXT NOT NULL UNIQUE,
    token TEXT NOT NULL UNIQUE,
    cid TEXT UNIQUE
);
```

The device name is something I choose, say `edge-a`. It exists before Docker has anything to say about it.

The token identifies this particular allocation. I generate it once, save it with the address and pass it to Docker as a label. If I ever retire `edge-a` and use the name again, I'd want a fresh token. Otherwise an old container with a familiar name could look surprisingly convincing.

The container ID can wait. Initially, the row looks like this, with the token shortened for readability.

```text
device    ip            token      cid
edge-a    172.30.77.17  9bc1...    NULL
```

Now imagine two copies of the script starting at once. Both could read the same list of free addresses. I use [BEGIN IMMEDIATE](https://www.sqlite.org/lang_transaction.html) before reading the pool so only one writer at a time gets to choose and record an address. A second writer can wait or get a busy error. The unique constraint gives me a final check.

I commit before calling Docker. Pulling an image can take a while, and keeping a write transaction open won't make Docker undo a successful launch if SQLite rolls back.

Only the process that inserted the row gets to launch the container. A second request for the same device goes straight to inspection. If it arrives a little too early, it may have to check again later.

## Kill the allocator

Try this in a fresh directory on a disposable Linux Docker host with Python 3.10 or later. Save the linked script as `ip_lab.py`. The example assumes the network name, container names and subnet are unused. Keep the same working directory and Docker context throughout.

```bash
docker network create --driver bridge \
    --subnet 172.30.77.0/24 \
    --ip-range 172.30.77.128/25 identity-lab

docker pull busybox:1.37
python3 ip_lab.py init
python3 ip_lab.py launch edge-a --crash started
```

That last command deliberately exits with status 77. It calls `os._exit(77)` immediately after `docker run -d` returns, before the script records the container ID.

Ask SQLite what happened.

```bash
python3 ip_lab.py list
```

```text
edge-a 172.30.77.17 pending
```

Now ask the device. Each container serves its name at `/id` so I can check the answer from a separate client on the bridge.

```bash
docker run --rm --network identity-lab busybox:1.37 \
    wget -qO- http://172.30.77.17:8080/id
```

Once the HTTP server is ready, I expect `edge-a`. That's the awkward state I wanted. The client can use the device while the allocator is still wondering whether it exists.

## Can I fill in the missing ID?

```bash
python3 ip_lab.py check edge-a
python3 ip_lab.py check edge-a
python3 ip_lab.py list
```

The script looks up `identity-edge-a` with `docker container inspect`. The name tells me where to look. Before accepting what I find, I check the allocation token, the requested and observed IPv4 addresses on the lab network, and whether the container is running. If I already have a container ID, that has to match too.

There's one more place for a race. I read the reservation, went off to talk to Docker and came back with an answer. Is it still the same reservation?

```sql
UPDATE leases SET cid = ?
WHERE device = ? AND token = ? AND ip = ?
  AND (cid IS NULL OR cid = ?);
```

Both ID parameters get the ID I just inspected. I expect one matching row. Running the check twice can confirm the same container twice. It can't silently replace a recorded ID with a different one.

This gives me a useful observation at one point in time. A container can still disappear immediately afterwards. The check also assumes I control who can create containers and set labels on the host.

## Move the crash one line earlier

```bash
python3 ip_lab.py launch edge-b --crash reserved
python3 ip_lab.py list
python3 ip_lab.py check edge-b
```

Again the launch exits with 77. This time the script dies just after committing the reservation, before contacting Docker. The check should fail and leave `edge-b` pending.

From SQLite's point of view, both crashes produced the same evidence. A device, an address, a token and an empty container ID.

In the first case I found a running container that matched. In the second I know exactly why there's nothing to find because I put the crash there myself. A recovery process waking up ten minutes later doesn't have that luxury. A request could still be in flight. The host could be unreachable.

I leave the address alone. A timer can tell me how long I've been waiting. It can't tell me who owns the address.

## What survives a reboot?

The lab containers use Docker's [unless-stopped restart policy](https://docs.docker.com/engine/containers/start-containers-automatically/). To try a host reboot, keep the network, containers and database intact. After Docker comes back, repeat the check and the HTTP request for `edge-a`. Compare the full ID and address from `list` with the ones you recorded before rebooting.

The script doesn't run a background repair loop. A stopped container keeps its reservation. A missing container needs investigation. I deliberately left automatic replacement and address release out of this experiment.

For a permanent removal I'd first retire the monitoring target, drain outstanding work and confirm the old container was gone. Only then would I let another device take the address.

For this throwaway lab, once you're done with the client, remove the resources in order. Keep the database if cleanup fails.

```bash
docker rm -f identity-edge-a &&
    docker network rm identity-lab &&
    rm lab.db
```

I started with a missing container ID. The most useful thing I had after the crash was the one ID I could write down before Docker started anything.
