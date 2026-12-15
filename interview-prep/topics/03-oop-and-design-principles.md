# 3. OOP and design principles

**Why they'll ask:** Used to test how you structure code. Expect a small class-design exercise.

| # | Topic | Must-know points | Expected questions |
|---|---|---|---|
| 1 | The four pillars | Encapsulation, abstraction, inheritance, polymorphism | Explain each with a real example, not a definition. |
| 2 | Classes vs objects | Blueprint vs instance; state and behaviour | What is the difference between a class attribute and an instance attribute? |
| 3 | Encapsulation | Hide state, expose behaviour | Why make a field private? How do getters/setters or properties help? |
| 4 | Abstraction | Abstract classes and interfaces | Abstract class vs interface? When choose which? |
| 5 | Inheritance | Is-a relationship, method overriding | What problems does deep inheritance cause? |
| 6 | Composition vs inheritance | Has-a relationship | Why "favour composition over inheritance"? Give an example. |
| 7 | Polymorphism | Overriding vs overloading; duck typing | Compile-time vs runtime polymorphism? |
| 8 | Coupling and cohesion | Low coupling, high cohesion | What does a highly coupled module look like? How do you reduce it? |
| 9 | S: Single Responsibility | One reason to change | Refactor a class that does parsing, validation and saving. |
| 10 | O: Open/Closed | Extend without modifying | Replace an if/else chain on type with polymorphism. |
| 11 | L: Liskov Substitution | Subtypes must be usable as the base | Why is Square extending Rectangle a classic violation? |
| 12 | I: Interface Segregation | Small, focused interfaces | What is wrong with one huge interface? |
| 13 | D: Dependency Inversion | Depend on abstractions | Dependency inversion vs dependency injection? |
| 14 | Singleton | One instance, global access | How implement it? Why is it often considered an anti-pattern? |
| 15 | Factory and Abstract Factory | Hide object creation | When does a factory beat calling the constructor? |
| 16 | Builder | Step-by-step construction | When is a builder better than a constructor with many parameters? |
| 17 | Strategy and State | Swap behaviour at runtime | Implement different payment methods or sort orders with Strategy. |
| 18 | Observer | Publish and subscribe | Where do you see Observer in real systems (events, UI, webhooks)? |
| 19 | Decorator and Adapter | Wrap to extend or to convert | Decorator vs Adapter vs Proxy? |
| 20 | Low-level design exercise | Entities, relationships, methods, extensibility | Design a parking lot, a library system, or an LRU cache. |

## Answers

### 1. The four pillars
**Q: Explain each with a real example, not a definition.**
Encapsulation: a `BankAccount` keeps `balance` private and exposes `deposit()` and `withdraw()` that enforce rules. Abstraction: you call `payment.pay(amount)` without knowing how cards or UPI are processed. Inheritance: `SavingsAccount` reuses `Account` and adds interest. Polymorphism: a list of different `Shape` objects each answers `area()` in its own way.

### 2. Classes vs objects
**Q: What is the difference between a class attribute and an instance attribute?**
A class attribute is shared by all instances (a counter, a constant); an instance attribute belongs to one object and is set in the constructor. Assigning through an instance creates a new instance attribute and shadows the class one, a common bug with mutable class attributes.

### 3. Encapsulation
**Q: Why make a field private?**
So other code cannot put the object into an invalid state; the class controls how data changes and can change its internals later without breaking callers.

**Q: How do getters/setters or properties help?**
They let you add validation, computed values or logging while keeping a simple attribute-style interface, so you do not need to redesign the API later.

### 4. Abstraction
**Q: Abstract class vs interface?**
An interface only declares what must be done (a contract, no state); an abstract class can also hold shared state and implemented methods and cannot be instantiated. Use an interface for unrelated classes sharing a capability, an abstract class when subclasses share code and are closely related.

### 5. Inheritance
**Q: What problems does deep inheritance cause?**
Tight coupling to the parent, fragile base classes (a change breaks many children), hard-to-follow behaviour, and subclasses inheriting methods that do not make sense for them. Keep hierarchies shallow and prefer composition.

### 6. Composition vs inheritance
**Q: Why "favour composition over inheritance"? Give an example.**
Composition is more flexible: you can swap parts at runtime and avoid inheriting unwanted behaviour. A `Car` has an `Engine` (pass in `PetrolEngine` or `ElectricEngine`) instead of `Car` extending `Engine`. Use inheritance only for a genuine "is-a" relationship.

### 7. Polymorphism
**Q: Compile-time vs runtime polymorphism?**
Compile-time (static) polymorphism is method overloading or operator overloading, resolved by the compiler. Runtime (dynamic) polymorphism is overriding, where the method called depends on the object's actual type. Python has no overloading by signature but uses duck typing instead.

### 8. Coupling and cohesion
**Q: What does a highly coupled module look like?**
It reaches into other classes' internals, depends on concrete classes, and breaks whenever they change. Reduce coupling with interfaces, dependency injection, and small public APIs.

### 9. S: Single Responsibility
**Q: Refactor a class that does parsing, validation and saving.**
Split it into a `Parser`, a `Validator` and a `Repository`, and let a small service coordinate them. Each has one reason to change, and each can be tested and replaced on its own.

### 10. O: Open/Closed
**Q: Replace an if/else chain on type with polymorphism.**
Instead of `if kind == "card": ... elif kind == "upi": ...`, define a `PaymentMethod` interface with `pay()` and one class per method. Adding a new method means adding a class, not editing the existing code.

### 11. L: Liskov Substitution
**Q: Why is Square extending Rectangle a classic violation?**
Code that sets width and height independently on a `Rectangle` breaks when given a `Square`, where changing one side changes the other. A subtype must honour the base type's contract so it can be used anywhere the base is expected.

### 12. I: Interface Segregation
**Q: What is wrong with one huge interface?**
Implementers are forced to define methods they do not need (often throwing "not supported"), and clients depend on things they never use. Split it into small role-based interfaces such as `Readable` and `Writable`.

### 13. D: Dependency Inversion
**Q: Dependency inversion vs dependency injection?**
Dependency inversion is the principle: high-level code should depend on abstractions, not concrete classes. Dependency injection is a technique for following it: pass the dependency in (constructor or parameter) instead of creating it inside. It also makes testing easier with fakes.

### 14. Singleton
**Q: How implement it?**
Make the constructor private (or control creation) and return one shared instance from a static accessor; in Python, a module-level object is the simplest singleton. For threads, create it safely (lock or eager initialisation).

**Q: Why is it often considered an anti-pattern?**
It is hidden global state, hard to test (cannot replace it easily), and couples code to a concrete class. Prefer passing a single shared instance through dependency injection.

### 15. Factory and Abstract Factory
**Q: When does a factory beat calling the constructor?**
When the concrete class depends on input or configuration (`create_notifier("sms")`), when creation is complex, or when you want callers to depend on an interface. An Abstract Factory creates families of related objects (for example a UI toolkit for Windows or Mac).

### 16. Builder
**Q: When is a builder better than a constructor with many parameters?**
When an object has many optional parameters or needs step-by-step construction: `Request.builder().url(u).header(h).timeout(5).build()` is more readable than a long argument list and can validate at `build()`.

### 17. Strategy and State
**Q: Implement different payment methods or sort orders with Strategy.**
Define an interface `PaymentStrategy.pay(amount)`; create `CardPayment` and `UpiPayment`; the `Checkout` class holds a strategy and delegates to it, so behaviour can be swapped at runtime. State is similar but the object changes its own strategy as its state changes (an order moving from Placed to Shipped).

### 18. Observer
**Q: Where do you see Observer in real systems (events, UI, webhooks)?**
Event listeners in UIs, publish/subscribe message systems, webhooks, and a model notifying its views. A subject keeps a list of observers and calls `update()` on each when its state changes; this decouples producers from consumers.

### 19. Decorator and Adapter
**Q: Decorator vs Adapter vs Proxy?**
Decorator wraps an object with the same interface to add behaviour (logging, caching). Adapter wraps an object to convert its interface into the one the client expects. Proxy has the same interface and controls access (lazy loading, permissions, remote calls).

### 20. Low-level design exercise
**Q: Design a parking lot, a library system, or an LRU cache.**
Method: clarify requirements, list entities and relationships, define classes with responsibilities, then walk through a scenario. Parking lot: `ParkingLot`, `Level`, `Spot` (by vehicle size), `Vehicle`, `Ticket`, a pricing strategy. LRU cache: a hash map from key to a node in a doubly linked list, move a node to the front on access and evict from the tail when full, giving O(1) `get` and `put`. Mention extensibility (new vehicle types, pricing rules) and thread safety.
