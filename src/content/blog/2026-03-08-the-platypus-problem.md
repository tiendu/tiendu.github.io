---
title: "The Platypus Problem: Thinking in Behaviors"
date: 2026-03-08
updatedDate: 2026-12-23
description: "An exploration of behavioral contracts and structural typing, using the platypus to illustrate where inheritance can become awkward."
topic: "Engineering Notes"
keywords:
  - "software design"
  - "behavioral contracts"
  - "inheritance"
  - "composition"
  - "structural typing"
  - "Python"
urlSlug: "the-platypus-problem"
---

The platypus is a mammal. It also lays eggs. It secretes milk through patches of skin, hunts underwater using electroreceptors in its bill, and the male carries venomous ankle spurs.

Imagine writing a small simulation in which all the mammals you've modelled so far give birth to live young. The first version of the base class might look like this.

```python
class Mammal:
    def give_birth_to_live_young(self) -> None:
        ...
```

Then somebody asks you to add a platypus.

```python
class Platypus(Mammal):
    pass
```

A platypus fits the classification perfectly. Now look at what a caller is allowed to ask it to do.

```python
class Platypus(Mammal):
    def give_birth_to_live_young(self) -> None:
        raise NotImplementedError("Platypuses lay eggs")
```

The exception is honest enough. I'd be more worried about how many callers have to learn about it. Every time I add a mammal, do I have to check every place that calls this method?

## A flag buys me a little time

I could put a condition around the call.

```python
if mammal.gives_live_birth:
    mammal.give_birth_to_live_young()
else:
    ...
```

That may be perfectly reasonable in one small simulation. It's when I find the same check in three places that I start wondering who the method really belongs to.

Then I add swimming, electroreception and, for a male platypus, venom delivery. I can spend quite a while finding names for subclasses.

```text
Mammal
`-- EggLayingMammal
    `-- VenomousEggLayingMammal
        `-- ElectroreceptiveVenomousEggLayingMammal
```

The hierarchy is no longer modelling a stable family. It is chasing independent behaviors by inventing new identities. Egg-laying, venom delivery, swimming, and electroreception are not levels in one tree.

I'd like to look at one of the callers before adding anything else.

## Defining a contract around the consumer

Suppose I'm writing a river-crossing simulation. At this point all I need is a way to ask an object to swim.

```python
from typing import Protocol


class Swimmer(Protocol):
    def swim(self) -> None:
        ...


def cross_river(subject: Swimmer) -> None:
    subject.swim()
```

Python's structural typing lets me try that interface with an ordinary class.

```python
class Platypus:
    def swim(self) -> None:
        print("Swimming")

    def lay_eggs(self) -> None:
        print("Laying eggs")
```

A static type checker can accept `cross_river(Platypus())` because the class supplies the required method. I didn't have to register it anywhere.

Suppose a second part of the simulation deals with egg laying. For that part I can describe a different requirement.

```python
class EggLayer(Protocol):
    def lay_eggs(self) -> None:
        ...


def observe_reproduction(subject: EggLayer) -> None:
    subject.lay_eggs()
```

Here I'm modelling an individual capable of laying eggs. If the simulation starts tracking age, sex or reproductive state, I'll need to decide when that operation is available and what happens when it isn't. The protocol alone says very little about that.

The nice thing is that the river crossing still has exactly one question to ask.

## Can a submarine swim?

I like trying an awkward example at this point. Suppose a toy submarine happens to have a method called `swim()`. The type checker is happy. Am I?

If all I want is an animation of something moving through water, probably. If I'm collecting observations of mammal behaviour, I've just lost a useful constraint. I might want the caller to select the animals in the study before it asks any of them to swim.

There's a smaller problem too. Read `cross_river` again. What tells me the subject got to the other bank?

For a toy animation, printing "Swimming" is enough. For a simulation that records successful crossings, I'd want to describe the river and make the result observable.

```python
class Swimmer(Protocol):
    def swim(self, distance_m: int) -> int:
        """Return the distance covered, in metres, up to distance_m."""
        ...


def cross_river(subject: Swimmer, width_m: int) -> bool:
    if width_m <= 0:
        raise ValueError("expected a positive width")
    return subject.swim(width_m) == width_m
```

Now a test can give me a swimmer that covers only half the distance and check that I don't record a crossing. I'd also want to know what happens on a second attempt. Does the swimmer start again at the bank? Is it still halfway across?

Those questions came from trying to use the object. I doubt I'd have thought of them while drawing a family tree.

## A less furry example

I run into the same problem with operations whose names seem obvious. Take a payment sender.

```python
from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class PaymentRequest:
    order_id: str
    amount_cents: int
    currency: str


class PaymentSender(Protocol):
    def send(self, request: PaymentRequest) -> None: ...


def submit(sender: PaymentSender, request: PaymentRequest) -> None:
    sender.send(request)
```

One implementation returns when a message enters a local queue. Another returns when the payment provider accepts the request. Both satisfy the signature.

Somewhere a caller is going to mark an order as paid. I'd want to read that code before deciding whether the two senders are interchangeable.

If the caller only needs confirmation that the request was queued, I can name the operation `enqueue` and return a receipt. If the caller needs a settled payment, it needs a way to observe settlement. A successful call to `send` may be much too early.

I'd write a test where the queue accepts the request and the provider later declines it. The useful assertion is about the state of the order. Checking that `send` was called once tells me very little.

## How many protocols do I need?

Sometimes I am tempted to introduce inheritance just to avoid repeating a few lines. I try to distinguish code reuse from a genuine shared contract before doing that.

A small amount of local duplication may be more honest than making one implementation inherit another implementation's assumptions.

I'd be equally wary of going through every class and turning every public method into a one-method protocol. If the only way to understand a short function is to open six files, I may have made the problem worse.

Sometimes a concrete class is exactly what the caller wants. Sometimes two objects genuinely share an implementation and a base class is a convenient way to keep it in one place.

What I like about the platypus is how easy it is to see which part of the original model I want to keep. It's still a mammal. I can still count it when I count mammals.

I just wouldn't ask the mammal census how the thing reproduces.
