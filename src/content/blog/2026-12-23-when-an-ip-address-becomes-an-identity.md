---
title: "When an IP Address Becomes an Identity"
date: 2026-12-23
description: "Two devices swap addresses in a small lab. The graphs still look fine. How would I know which device I was monitoring?"
topic: "Engineering Notes"
keywords:
  - "IPAM"
  - "monitoring"
  - "networking"
  - "resource identity"
  - "recovery"
urlSlug: "when-an-ip-address-becomes-an-identity"
pinned: false
---

Suppose I have two temperature sensors in a lab. One sits near the window. The other sits next to a rack of equipment.

Every minute I ask each sensor for a reading and append it to a file. I name the files after the IP addresses because, well, I already have the addresses.

```text
192.0.2.17.csv
192.0.2.18.csv
```

One morning I rebuild the lab. Both sensors come back online. The graphs pick up where they left off.

A few hours later I open the window and the rack gets colder.

## Both sensors are fine

Imagine the sensors are small programs running in containers. I let the lab assign addresses as the containers come up. This morning they happened to start in a different order and got each other's addresses.

| Address | Yesterday | Today |
| --- | --- | --- |
| 192.0.2.17 | Window | Rack |
| 192.0.2.18 | Rack | Window |

A check that polls both addresses gets two perfectly reasonable temperatures. Even looking for a sudden jump in the readings might tell me very little. At six in the morning the two ends of the room could be at roughly the same temperature.

I can fix the labels on the graphs in a minute. That leaves me with two files, each containing a bit of history from the wrong end of the room. When did the switch happen?

I wish I'd written one more column.

## What am I measuring?

My first thought was to have each sensor return a serial number along with the temperature.

Then I wondered what I'd do if the sensor by the window broke and I replaced it.

If I'm interested in the temperature by the window, I'd like the graph to continue across the replacement. If I'm trying to work out whether a particular sensor has been drifting, joining the two sets of readings would be a fairly silly thing to do.

I'd keep both pieces of information.

```csv
time,location,sensor_id,address,celsius
06:01,window,s7,192.0.2.17,21.4
06:02,window,s7,192.0.2.18,21.3
06:03,window,s9,192.0.2.18,21.5
```

At 06:02 the address changed. At 06:03 I replaced the sensor. I can still plot either graph.

There is a catch. If I fill in the location by looking up the IP in yesterday's spreadsheet, I've carefully preserved the original mistake in a nicer file format.

In this little lab I can give each simulated sensor a stable ID in its configuration and keep a record of where I put it. The collector can use the ID returned with the reading to look up the location at the time of collection. An unfamiliar ID gives me a reading to set aside until I know where it came from.

If I control both programs, I'd probably stop here.

## Suppose I can't change the collector

Now suppose the collector is an old program that only understands a list of addresses. All it gets back from a sensor is a number.

For two sensors I'd put the address assignments in the lab configuration and keep those addresses out of the automatic pool. I'd want a failed startup to leave a gap in the graph if the requested address was unavailable.

The interesting bit comes a few months later when I take the rack out of the lab.

Can I use its address for something else?

The container is gone. The address is free. The collector is still polling it once a minute.

I could leave the address unused for a week and have exactly the same problem next Monday.

## A small test for address reuse

I'd try this with deliberately silly readings. Have one program always return 11 and another always return 99. That saves me opening the window.

1. Start the first program at a fixed address and wait for the collector to record 11.
2. Remove the program and leave the collector running.
3. Start the second program at the same address and let it return 99.
4. Look at the history of the first program.

If 99 turns up in that history, I know what has to change before I can reuse the address.

I'd retire the old polling target, let any outstanding polls finish and close out its history. Then I'd add the replacement as a fresh target and repeat the test. Some collectors might reopen the old file simply because the address matches. In that case I'd need to archive the file first or give the new device a different address.

## Did the collector get the message?

One last wrinkle. Suppose I automate the cleanup, send a request to remove the old polling target and get a timeout.

I don't know whether the collector applied the change. For a lab this small I can leave the address set aside and check the collector when it's available again. If I can query its active configuration, I have somewhere useful to start. If all I have is a quiet graph, I know very little. The collector might just be offline.

That's a fairly long way to get from two CSV files to a rule for reusing an IP address.

I started out wondering whether anything was still listening at the address. I'd also like to know who's still calling it and what they expect to find there.
