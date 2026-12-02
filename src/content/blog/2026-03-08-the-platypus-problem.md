---
title: "The Platypus Problem: Thinking in Behaviors"
date: 2026-03-08
updatedDate: 2026-12-02
description: "An exploration of behavioral contracts, composition and structural typing, using the platypus to illustrate where inheritance can become awkward."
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

None of this makes the platypus broken. It only makes the platypus a problem for a model that assumed the category *mammal* completely determined behavior.

A similar problem can arise in software. We may observe several familiar objects, extract what they appear to have in common, and put those operations on a parent class before we understand which assumptions will hold across the domain.

```python
class Mammal:
    def give_birth_to_live_young(self) -> None:
        ...
```

Then the platypus appears:

```python
class Platypus(Mammal):
    pass
```

The biological classification may be correct. The software contract is not. The platypus did not break the hierarchy. The hierarchy promised behavior that the category never guaranteed.

That is the platypus problem:

> We design a model from what we know today, then reality reveals behavior the model never predicted.

What interests me is not whether the original designer could have predicted the platypus, but whether the contract could have been narrower. A classification can be useful even when the members do not share every capability.

## The Original Model Looked Reasonable

The original abstraction can look quite reasonable when the examples available at the time are consistent.

Suppose every mammal known to the original system gives birth to live young. The model looks natural:

```python
class Mammal:
    def give_birth_to_live_young(self) -> None:
        ...
```

But the class does more than classify an object. It makes a promise:

```text
Anything accepted as a Mammal supports live birth.
```

Then the platypus arrives.

Now the system can lie:

```python
class Platypus(Mammal):
    def give_birth_to_live_young(self) -> None:
        raise NotImplementedError("Platypuses lay eggs")
```

It can weaken the contract with flags and conditionals:

```python
if mammal.gives_live_birth:
    mammal.give_birth_to_live_young()
else:
    ...
```

Or it can rebuild the hierarchy around every discovery:

```text
Mammal
`-- EggLayingMammal
    `-- VenomousEggLayingMammal
        `-- ElectroreceptiveVenomousEggLayingMammal
```

The hierarchy is no longer modelling a stable family. It is chasing independent behaviors by inventing new identities. Egg-laying, venom delivery, swimming, and electroreception are not levels in one tree.

These are separate capabilities. In this example, representing them through a single ancestry makes the model harder to extend than representing the capabilities independently.

## When categories do not guarantee capabilities

A category answers:

```text
What kind of thing is this?
```

A behavioral contract answers:

```text
What can I safely ask this thing to do?
```

Those questions are not equivalent.

Inheritance can obscure the difference if a base class combines classification with behavioral guarantees:

```python
class Platypus(Mammal):
    ...
```

This says that `Platypus` belongs to the `Mammal` family.

In software, it also says that a `Platypus` can be used anywhere a `Mammal` is expected and can keep every promise made by `Mammal`.

That second claim is stronger. For an operation that uses a particular capability, the guarantee may matter more than the family name.

For example, an operation that only needs swimming can depend on a swimmer:

```python
from typing import Protocol


class Swimmer(Protocol):
    def swim(self) -> None:
        ...


def cross_river(subject: Swimmer) -> None:
    subject.swim()
```

The operation does not care whether the subject is a mammal, bird, fish, robot, or submarine.

It cares about one promise:

```text
This thing can swim.
```

That is behavior-first design.

## Defining a contract around the consumer

I find it helpful to name a behavior when a consumer actually needs it.

The river-crossing workflow defines `Swimmer` because swimming is what the workflow requires:

```python
class Platypus:
    def swim(self) -> None:
        print("Swimming")


platypus = Platypus()
cross_river(platypus)
```

No inheritance is required.

Later, reproduction becomes relevant. Only then do we name the new capability:

```python
class EggLayer(Protocol):
    def lay_eggs(self) -> None:
        ...


def observe_reproduction(subject: EggLayer) -> None:
    subject.lay_eggs()
```

The concrete object can provide it:

```python
class Platypus:
    def swim(self) -> None:
        print("Swimming")

    def lay_eggs(self) -> None:
        print("Laying eggs")
```

The old `Swimmer` contract does not change. The old `cross_river()` workflow does not change. Only the new reproduction workflow depends on `EggLayer`.

New knowledge produced a new contract, not a new ancestry.

One way to extend this model is to define a small new contract for the behavior and implement it where it is supported. If the old consumer does not need the new capability, its contract can remain unchanged.

## Behavior Forms a Graph, Not a Tree

A platypus may satisfy several independent contracts:

```text
Platypus
|- Swimmer
|- EggLayer
|- Venomous
`- Electroreceptive
```

Other things may share only some of them:

```text
Dolphin
|- Swimmer
`- LiveBearer

Snake
|- EggLayer
`- Venomous

Submarine
|- Swimmer
`- Electroreceptive
```

The submarine matters.

It has no meaningful place in the animal hierarchy, yet it can participate in operations that require swimming or electrical detection.

Different categories can contain things with the same capability. A capability-oriented model can represent those overlaps without requiring a common ancestor. I find that useful for thinking about software dependencies, which often form a graph rather than a single hierarchy.

## From One Object to an Entire Architecture

I also find this way of thinking useful beyond individual classes, particularly when defining the boundaries of workflows.

A checkout workflow does not need to know the complete identity of every component. It needs a set of behaviors:

```text
Checkout
|- Priceable
|- Reservable
|- Chargeable
`- Notifiable
```

A deployment workflow may require:

```text
Deployment
|- Buildable
|- Testable
|- Deployable
|- Observable
`- Rollbackable
```

A data pipeline may require:

```text
Pipeline
|- Readable
|- Transformable
|- Writable
|- Retryable
`- Observable
```

Each implementation can satisfy one or more contracts independently. A payment adapter can be `Chargeable` without inheriting from a universal `PaymentMethod` base class.

A queue, database, or local file can be `Readable` without sharing ancestry.

A container platform and a shell script can both be `Deployable` even though they are completely different kinds of things.

The architecture becomes a composition of promises:

```python
class Chargeable(Protocol):
    def charge(self, amount: int) -> str:
        ...


class Notifiable(Protocol):
    def notify(self, message: str) -> None:
        ...


def complete_checkout(
    payment: Chargeable,
    notifier: Notifiable,
    amount: int,
) -> None:
    receipt = payment.charge(amount)
    notifier.notify(f"Payment completed: {receipt}")
```

The workflow can express its direct dependencies through the behaviors it invokes. Other concerns, such as state, lifecycle and security, may still constrain the overall design. The same idea can be applied at several levels:

```text
object -> capability
module -> port
service -> API contract
workflow -> required effects
system -> composition of behaviors
```

Behavioral boundaries can be one useful way to organize the architecture alongside domain models and other constraints.

## Where behavior fits in the design

Focusing on behavior does not mean that data, state, identity, or concrete objects disappear. It means callers can depend on the capabilities they need without necessarily depending on the whole domain model.

- Data is consumed and produced by behavior.
- State is changed through behavior.
- Identity selects which state behavior acts upon.
- Invariants restrict valid behavior.
- Persistence records or restores state transitions.
- Authorization controls who may invoke behavior.
- Services expose behavior across a network.
- Workflows compose several behaviors into a larger one.

A bank account may still have identity and state:

```python
class Account:
    def __init__(self, balance: int) -> None:
        self._balance = balance

    def withdraw(self, amount: int) -> None:
        if amount <= 0:
            raise ValueError("Amount must be positive")

        if amount > self._balance:
            raise ValueError("Insufficient funds")

        self._balance -= amount
```

But a consumer that only needs withdrawal should depend on the behavior it uses:

```python
class Withdrawable(Protocol):
    def withdraw(self, amount: int) -> None:
        ...
```

The account remains a concrete object. Its identity still exists. Its state still matters. Its invariants still hold. None of that requires callers to depend on a taxonomic hierarchy.

Domain objects and behavioral interfaces can coexist; they answer different design questions.

In Python, these choices are independent. A dataclass can describe a value, a plain class can manage state, and a protocol can describe the part of either object that a consumer needs. For example:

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

`submit` does not need to know which class implements `send`. Compose the concrete sender at the application boundary. The dataclass generates convenient value-like methods; it does not make payment validation, authorization or idempotency automatic. Those remain part of the real behavioral contract. Python type checkers can check structural compatibility, but matching signatures alone do not prove that two implementations behave alike.

## Behavior Is More Than a Method Name

A protocol is not just a matching method signature.

A real behavioral contract also includes meaning:

```text
withdraw(amount):
- rejects invalid amounts
- rejects amounts above the available balance
- changes the balance exactly once
- leaves state unchanged when it fails
- defines how retries are handled
```

Behavior includes:

- preconditions
- postconditions
- failure semantics
- state transitions
- side effects
- ordering guarantees
- idempotency
- concurrency rules

Structural typing makes contracts easy to adopt, but the architecture depends on implementations keeping the full promise.

The question is not merely:

```text
Does this object have the method?
```

It is:

```text
Can this implementation safely keep the behavior the consumer expects?
```

That is still behavior-first.

## Existing Objects Can Be Adapted

Sometimes an existing object already provides the capability under a different interface:

```python
class LegacyPlatypus:
    def use_ankle_spur(self) -> None:
        print("Using the ankle spur")
```

A new workflow expects:

```python
class Venomous(Protocol):
    def deliver_venom(self) -> None:
        ...
```

Adapt the old behavior:

```python
class VenomousAdapter:
    def __init__(self, platypus: LegacyPlatypus) -> None:
        self._platypus = platypus

    def deliver_venom(self) -> None:
        self._platypus.use_ankle_spur()
```

The old implementation remains unchanged. The new consumer remains small.

No ancestry is invented merely to connect them.

## A Little Duplication Is Often Safer

Sometimes I am tempted to introduce inheritance just to avoid repeating a few lines. I try to distinguish code reuse from a genuine shared contract before doing that.

A small amount of local duplication may be more honest than making one implementation inherit another implementation's assumptions.

If shared behavior later becomes substantial and stable, extract the mechanism through composition:

```python
class SwimmingMotion:
    def swim(self) -> None:
        print("Swimming")


class Platypus:
    def __init__(self, motion: SwimmingMotion) -> None:
        self._motion = motion

    def swim(self) -> None:
        self._motion.swim()
```

Composition is one way to share the implementation without introducing a new inheritance relationship.

## What I take away from the platypus

The platypus did not expose a defective animal.

It exposed a defective assumption:

```text
Category determines capability.
```

Once that assumption is removed, the model becomes simpler. A river-crossing operation needs a `Swimmer`. A reproduction study needs an `EggLayer`.

A venom study needs something `Venomous`. A checkout needs something `Chargeable`. A deployment needs something `Deployable` and `Rollbackable`.

A pipeline needs something `Readable`, `Writable`, and `Observable`. None of these consumers needs a complete ancestry. They need promises.

For me, the platypus is a useful reminder of the limitations of inheritance when capabilities vary independently or the domain is still poorly understood. Inheritance remains useful when a shared contract is stable and substitutability really holds. Small interfaces and composition are alternatives when that is not the case.

When a new capability becomes relevant, this is the approach I tend to try:

1. name the behavior
2. define the smallest useful contract
3. implement it where the behavior is real
4. adapt existing code when necessary
5. leave unrelated contracts and consumers unchanged

This is not a recipe for every architecture. Too many small interfaces can also make a system difficult to follow, and a well-understood hierarchy may be the simplest model. I like to start with the smallest contract that is useful, then revisit it as I learn more about the domain.
