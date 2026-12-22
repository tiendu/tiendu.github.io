---
title: "I Built an IPAM Proxy for Docker on Windows. Then I Found HNS."
date: 2026-11-19
updatedDate: 2026-12-23
description: "How I went from a Docker API proxy to native HNS address allocation, including what I learned about multiple prefixes and reserved addresses."
topic: "Engineering Notes"
keywords:
  - "Windows"
  - "Docker"
  - "container networking"
  - "IPAM"
  - "HNS"
  - "prefix delegation"
  - "PowerShell"
urlSlug: "windows-container-ipam-and-hns"
pinned: false
---

I wrote a proxy to pick an IP address for each Windows container. I took it out, put it back, then took it out again.

The second time I removed it, the part of the proxy I still needed fit in two bits.

## One address per service

Imagine three containers listening on port 8080. I wanted a client on another machine to reach them like this.

| Service | Client connects to |
| --- | --- |
| A | `172.30.40.20:8080` |
| B | `172.30.40.21:8080` |
| C | `172.30.40.22:8080` |

The awkward part was deciding which addresses the containers could use. The host had access to a few small blocks of addresses inside a larger network. Anything in the gaps could belong to someone else.

For example, suppose these two blocks belong to the same interface on a `172.30.40.0/24` network.

| Allocation block | Address range |
| --- | --- |
| `172.30.40.16/28` | `172.30.40.16`–`172.30.40.31` |
| `172.30.40.64/28` | `172.30.40.64`–`172.30.40.79` |

An allocator that starts at `.16` and works its way up to `.79` has a fairly serious problem somewhere around `.32`.

On Linux, I might have reached for `docker network create --ip-range`. But Microsoft's [Windows container networking documentation](https://learn.microsoft.com/en-us/virtualization/windowscontainers/container-networking/architecture) lists `--ip-range` and `--ipam-driver` among the unsupported `docker network create` options on Windows.

I figured I could make the decision just before the request reached Docker.

## A small change to a large API

My proxy sat between the Docker client and the Engine. For a container on the network I cared about, it would pick an address and add it to the endpoint configuration in the create request. Other requests could pass through.

```json
{
  "NetworkingConfig": {
    "EndpointsConfig": {
      "service-net": {
        "IPAMConfig": {
          "IPv4Address": "172.30.40.20"
        }
      }
    }
  }
}
```

I liked how little the client needed to know about the network. Then I started thinking about what the proxy needed to know.

Suppose two requests arrive together. Both query Docker for occupied addresses. Both see the same free IP. Both choose it. A lock only around the lookup does not solve the race if the lock is released before the Engine has accepted the request.

I'd have to keep track of reservations while requests were in flight. If Docker accepted a request and the connection dropped before I got the response, I'd also need a way to find out what happened before handing that address to anyone else.

And "other requests could pass through" was doing a lot of work. Following logs means forwarding a stream. An interactive `docker exec -it` session needs traffic to flow in both directions. I could get the JSON rewrite right and still break someone's terminal.

All I wanted was a smaller pool.

## The setting I missed

Windows Host Networking Service (HNS) can describe a parent subnet and smaller allocation blocks inside it. The property I needed was `IpSubnets`.

Here's the relevant part of a legacy HNS network definition, using the example addresses above.

```json
{
  "AddressPrefix": "172.30.40.0/24",
  "GatewayAddress": "172.30.40.1",
  "IpSubnets": [
    { "IpAddressPrefix": "172.30.40.16/28" },
    { "IpAddressPrefix": "172.30.40.64/28" }
  ]
}
```

The parent prefix still describes the network. The two smaller prefixes tell HNS where to find addresses for endpoints. That distinction let me keep one `l2bridge` network on the interface.

I submitted the network definition directly to HNS. Once Docker recognized the resulting network, it could create containers normally and HNS could assign addresses from the smaller pool.

That was the first time I removed the proxy.

## It depended on the address

The early tests were encouraging. Several containers started successfully, each with a different IP from the intended pool. But another container failed during network attachment. Docker reported a generic compute-system creation error. The HNS event log pointed more specifically to endpoint attachment and IP configuration.

I spent some time looking at how many containers I was starting at once. More resources helped with parallel startup. I could still get an attachment failure.

The useful experiment was to hold the workload steady and change the address. In my setup, the first and last addresses of the delegated blocks gave me trouble. Skipping them avoided the failure.

For the second block, that left me with this policy.

| Address | Treatment |
| --- | --- |
| `172.30.40.64` | Skip the first address |
| `172.30.40.65`–`172.30.40.78` | Allocation candidates |
| `172.30.40.79` | Skip the last address |

Those boundaries belong to the smaller block. Both addresses sit well inside the parent `/24`. Looking only at the parent network, I wouldn't have picked either of them out.

I still don't know exactly why attachment failed at those addresses. I had a repeatable way to avoid the problem, so I brought back the proxy and taught it to skip the two ends of each block.

Then I went back to the schema.

## Two flags

The [HCN schema](https://learn.microsoft.com/en-us/virtualization/api/hcn/hns_schema#ipsubnetflags) lists two flags that caught my eye. `EnableBroadcast` has value 1 and `ReserveNetworkAddress` has value 2.

```powershell
$flags = 1 -bor 2
```

In the legacy HNS definition I applied the result to each entry in `IpSubnets`. For example, the second entry became

```json
{ "IpAddressPrefix": "172.30.40.64/28", "Flags": 3 }
```

With both bits set, HNS skipped the two boundary addresses in my tests and continued allocating from the next block when the first ran out of candidates. I tested the combined setting. I didn't run a separate experiment for every possible flag value.

The name `EnableBroadcast` deserves a little care here. It affects how HNS handles the block. The underlying network still decides whether broadcast traffic goes anywhere.

For two blocks of sixteen addresses, that gives me 28 candidates before any other exclusions. I wouldn't use that arithmetic as a container capacity benchmark. I'd check the actual endpoint addresses, start the intended workload at the expected concurrency and connect to each service from a second machine.

## Do I still need the proxy?

For this setup, no. The only decision I needed the proxy to make was whether an address was eligible. HNS could make that decision itself.

Building the proxy did give me a convenient way to vary one address at a time. That was how I found out which part of the allocation policy mattered.

Sometimes writing more software is how you discover that you need less software.
